import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { ProvisioningError } from "#exceptions/provisioning_errors";
import { signupPaused } from "#exceptions/signup_error";
import { TeamErrors } from "#exceptions/team_error";
import Account from "#models/account";
import { AccountDirectory } from "#services/accounts/account_directory";
import { invalidateAccountView } from "#services/accounts/account_profile_service";
import { deliverStaffMessage } from "#services/accounts/staff_delivery";
import { lockAccountShops } from "#services/members/shop_members";
import { maskRecipient } from "#services/messaging/phone";
import { adminShopUrl } from "#services/platform/admin_url";
import { notifyNewSignupLater } from "#services/platform/operator_notifier";
import { PlatformAudit } from "#services/platform/platform_audit";
import { shopUrlFor } from "#services/platform/shop_url";
import { signupConfig, type SignupMode } from "#services/platform/signup_config";
import {
    provisioningRefusal,
    SIGNUP_CURRENCY,
    signupPlanKey,
    slugRefusal,
    stampSelfServe,
    toDateOnly,
} from "#services/platform/signup_service";
import { checkSignupSlug } from "#services/platform/signup_slug_policy";
import { type SampleChoice, SampleDataService, type SampleOutcome, sampleStamp } from "#services/samples/sample_data_service";
import { kindBranding } from "#services/samples/sample_kinds";
import { TenantProvisioningService } from "#services/tenant_provisioning_service";

type Id = bigint | number | string;

/** What `POST /staff/shops` answers. */
export interface CreatedShop {
    shop: { id: number; slug: string; name: string; status: "active" | "pending_review" };
    membership_id: number;
    admin_url: string;
    shop_url: string;
    trial_ends_at: string | null;
    shops: { used: number; max: number };
    /** Whether the sample products are in already, on their way, or not asked for. */
    samples: SampleOutcome;
}

/**
 * The signup mode a switcher shop follows: `review` holds it for review, `open` publishes it.
 * `closed` only closes the public marketing form; a signed-in account with a verified phone is
 * already known, so its new shop is created and held for review instead of refused.
 */
function switcherMode(mode: SignupMode): "review" | "open" {
    return mode === "open" ? "open" : "review";
}

/**
 * Self-serve shop creation from the shop switcher (`docs/multi-workspace.md` §3.9, §5.1). One
 * `postgres_admin` transaction:
 *
 * 1. The account must have **verified** a phone (403 `E_PHONE_VERIFICATION_REQUIRED`): a verified
 *    phone belongs to exactly one account, so the per-account cap is also a per-phone cap.
 * 2. The slug passes the signup slug policy (the same `E_SLUG_*` answers and suggestions as signup).
 * 3. Under the account's shop lock (`lockAccountShops`), the cap: shops the account **created** that
 *    are live or were closed less than `ACCOUNT_SHOP_COOLDOWN_DAYS` ago, against `accounts.max_shops`
 *    else `ACCOUNT_MAX_SHOPS` → 422 `E_SHOP_LIMIT_REACHED` + `used`, `max`. Promotions and transfers
 *    never count (the count reads `tenants.created_by_account_id`).
 * 4. `provisionInTrx` exactly like signup: the default plan, `SIGNUP_TRIAL_DAYS` (14), no setup fee,
 *    the account as owner and creator; the provenance stamp `attributes.signup = { source:
 *    'switcher', account_id, at, mode }` (trial expiry and the console key on it), and review mode
 *    holds the storefront.
 *
 * After commit: the sample data when it was asked for (`docs/samples.md`), a `tenant.switcher_create` platform audit row (system actor), the operator alert, the
 * shop-created mail when the account has an email, and the account's cached shop list is busted.
 */
export const AccountShopService = {
    async createShop(accountId: Id, input: { name: string; slug: string } & SampleChoice): Promise<CreatedShop> {
        const account = await Account.query({ client: db.connection("postgres_admin") })
            .apply((scopes) => scopes.summary())
            .where("id", String(accountId))
            .firstOrFail();
        if (!account.phoneVerifiedAt || !account.phone) throw TeamErrors.phoneRequired();

        const config = signupConfig();
        const mode = switcherMode(config.mode);
        const verdict = await checkSignupSlug(input.slug);
        if (!verdict.available) throw slugRefusal(verdict);
        const planKey = await signupPlanKey();
        if (!planKey) {
            logger.error("switcher shop refused: no live plan to start a shop on");
            throw signupPaused();
        }
        const name = input.name.trim();
        const now = DateTime.utc();
        const verifiedEmail = account.emailVerifiedAt && account.email ? String(account.email) : null;

        const stamp = await sampleStamp(input);

        let outcome;
        try {
            outcome = await db.connection("postgres_admin").transaction(async (trx) => {
                await lockAccountShops(trx, account.id);
                const usage = await AccountDirectory.shopUsage(account.id, trx);
                if (usage.used >= usage.max) throw TeamErrors.shopLimit(usage.used, usage.max);
                const provisioned = await new TenantProvisioningService().provisionInTrx(trx, {
                    slug: verdict.slug,
                    name,
                    planKey,
                    currencyCode: SIGNUP_CURRENCY,
                    ownerAccountId: Number(account.id),
                    createdByAccountId: Number(account.id),
                    branding: kindBranding(input.shopKind),
                    billing: {
                        trialDays: config.trialDays,
                        setupFee: 0,
                        billingPhone: account.phone,
                        billingEmail: verifiedEmail,
                    },
                });
                await stampSelfServe(
                    trx,
                    provisioned.id,
                    {
                        signup: { source: "switcher", account_id: Number(account.id), at: now.toISO(), mode, ...stamp.signup },
                        ...stamp.samples,
                    },
                    mode === "review",
                    now,
                );
                const subscription = (await trx
                    .from("subscriptions")
                    .where("id", provisioned.subscriptionId)
                    .select("trial_ends_at")
                    .first()) as { trial_ends_at: Date | string | null } | null;
                return {
                    provisioned,
                    trialEndsAt: subscription?.trial_ends_at ?? null,
                    usage: { used: usage.used + 1, max: usage.max },
                };
            });
        } catch (error) {
            if (error instanceof ProvisioningError) throw provisioningRefusal(error, verdict.slug);
            throw error;
        }

        const tenantId = outcome.provisioned.id;
        const slug = verdict.slug;
        await invalidateAccountView([account.id]);
        await PlatformAudit.record(null, {
            action: "tenant.switcher_create",
            entityKind: "tenant",
            entityId: tenantId,
            tenantId,
            payload: { slug, plan_key: planKey, mode, account_id: Number(account.id), trial_days: config.trialDays },
        }).catch((error: unknown) => logger.warn({ err: String(error), tenantId }, "switcher shop audit write failed"));
        void notifyNewSignupLater({ tenantId, slug, name, phone: account.phone, mode, ref: "switcher" });
        if (account.email) {
            void deliverStaffMessage({
                kind: "shop_created",
                to: String(account.email),
                shopName: name,
                shopUrl: shopUrlFor(slug),
                adminUrl: adminShopUrl(slug),
                trialDays: config.trialDays,
                pendingReview: mode === "review",
                locale: account.locale,
            }).catch((error: unknown) => logger.warn({ err: error, tenantId }, "shop created mail not sent"));
        }
        logger.info({ tenantId, slug, phone: maskRecipient(account.phone), mode }, "switcher shop created");
        const samples = await SampleDataService.ensure(tenantId);

        return {
            shop: { id: tenantId, slug, name, status: mode === "review" ? "pending_review" : "active" },
            membership_id: outcome.provisioned.ownerUserId,
            admin_url: adminShopUrl(slug),
            shop_url: shopUrlFor(slug),
            trial_ends_at: toDateOnly(outcome.trialEndsAt),
            shops: outcome.usage,
            samples,
        };
    },
};
