import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";
import { createHash, randomBytes } from "node:crypto";

import {
    PlanArchived,
    PlanNotFound,
    ProvisioningError,
    SlugInvalid,
    SlugReserved,
    SlugTaken,
} from "#exceptions/provisioning_errors";
import { SignupError, signupPaused } from "#exceptions/signup_error";
import { ledgerFields } from "#models/signup";
import { AccountDirectory, type AccountShopUsage } from "#services/accounts/account_directory";
import { AccountService } from "#services/accounts/account_service";
import { lockAccountShops, ShopMembers } from "#services/members/shop_members";
import { maskRecipient } from "#services/messaging/phone";
import { recordSignupResult } from "#services/metrics/domain_metrics";
import { adminOrigin, adminShopUrl } from "#services/platform/admin_url";
import { notifyNewSignupLater } from "#services/platform/operator_notifier";
import { PlatformAudit } from "#services/platform/platform_audit";
import { clientHash } from "#services/platform/public_form";
import { shopUrlFor } from "#services/platform/shop_url";
import { signupConfig, signupRef, type SignupMode } from "#services/platform/signup_config";
import { checkSignupSlug, type SignupSlugAvailability } from "#services/platform/signup_slug_policy";
import {
    existingShopsFor,
    membershipsOfPhone,
    type PeekedVerification,
    SignupVerificationService,
    verificationTokenHash,
} from "#services/platform/signup_verification_service";
import { type SampleChoice, SampleDataService, type SampleOutcome, sampleStamp } from "#services/samples/sample_data_service";
import { kindBranding } from "#services/samples/sample_kinds";
import { TenantProvisioningService } from "#services/tenant_provisioning_service";

/**
 * Self-serve shop creation (PLAN P8.3 `signup_service`, design 05 §3.3, E5).
 *
 * 1. A per-token lock (`signup:<sha256(token)>`, 30 s): a second concurrent submit is 409
 *    `E_SIGNUP_IN_PROGRESS`.
 * 2. Idempotency: an `Idempotency-Key` that already completed for the same verification replays the
 *    stored shop with a **fresh** handoff code (the first may be spent), but only while the `svt_`
 *    token's TTL lasts; after that it is 410 `E_VERIFICATION_EXPIRED` (sign in with the phone). A failed attempt does not
 *    burn its key, so a retry after `E_SLUG_TAKEN` with the same key and a new slug works.
 * 3. Checks before any write: the token (unknown / expired → 410 `E_VERIFICATION_EXPIRED`, spent by
 *    another key → 409 `E_VERIFICATION_USED` + `existing_shops`), the slug rules (the E2 answer), and
 *    the per-account cap of the account holding the phone verified (`docs/multi-workspace.md` §3.9:
 *    shops it created that are live or closed within `ACCOUNT_SHOP_COOLDOWN_DAYS`, against
 *    `accounts.max_shops`, else `ACCOUNT_MAX_SHOPS`) → 403 `E_SIGNUP_SHOP_CAP` + `limit`, `used`,
 *    `existing_shops`.
 * 4. One `postgres_admin` transaction: a per-phone advisory lock (two first signups of one phone
 *    cannot both mint an account) → `AccountService.resolveForSignup` with the phone **from the
 *    token's row, never the body** (an account holding it verified gets the shop attached; else a new
 *    account) → the account's shop lock and a re-count of the cap → consume the `svt_` token
 *    (conditional update) → `provisionInTrx` with that account as owner and creator, on the default
 *    plan with `trialDays = SIGNUP_TRIAL_DAYS` and `setupFee: 0` (no day-one invoice) → the ledger row
 *    → `tenants.attributes.signup` (and, in `review` mode, maintenance on with
 *    `attributes.pause.reason = "signup_review"`) → mint the `sgh_` handoff. Any failure rolls all of
 *    it back, so the token stays usable; the failure is then recorded in the ledger on its own.
 * 5. After commit: the sample data when it was asked for (`docs/samples.md`; a retry of the request picks
 *    up unfinished seeding), a `tenant.signup` platform audit row (system actor, no raw IP), the metric, and
 *    the operator alert.
 */
export const SIGNUP_HANDOFF_TTL_SECONDS = 120;
export const SIGNUP_HANDOFF_PREFIX = "sgh_";
export const SIGNUP_CURRENCY = "IRR";
export const SIGNUP_REVIEW_MESSAGE = "این فروشگاه به‌زودی باز می‌شود.";

function admin() {
    return db.connection("postgres_admin");
}

export interface SignupCreateInput extends SampleChoice {
    verificationToken: string;
    idempotencyKey: string;
    shopName: string;
    slug: string;
    email?: string | null;
    password?: string | null;
    termsVersion?: string | null;
    utm?: Record<string, string> | null;
    ref?: string | null;
    ip?: string | null;
    userAgent?: string | null;
}

export interface SignupCreateResult {
    replayed: boolean;
    tenant: { id: number; slug: string; name: string };
    shopUrl: string;
    adminUrl: string;
    handoffUrl: string;
    handoffExpiresAt: DateTime;
    trialEndsAt: string | null;
    status: "active" | "pending_review";
    /** Whether the sample products are in already, on their way, or not asked for. */
    samples: SampleOutcome;
}

/** A fresh handoff code for `userId` on `tenantId`, inserted on `trx` under that tenant's RLS scope. */
async function mintHandoff(
    trx: TransactionClientContract,
    tenantId: number,
    userId: number,
): Promise<{ code: string; expiresAt: DateTime }> {
    const code = `${SIGNUP_HANDOFF_PREFIX}${randomBytes(32).toString("base64url")}`;
    const now = DateTime.utc();
    const expiresAt = now.plus({ seconds: SIGNUP_HANDOFF_TTL_SECONDS });
    await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
    await trx.table("signup_handoff_tokens").insert({
        tenant_id: tenantId,
        user_id: userId,
        token_hash: createHash("sha256").update(code, "utf8").digest("hex"),
        created_at: now.toJSDate(),
        expires_at: expiresAt.toJSDate(),
    });
    return { code, expiresAt };
}

/** `https://dashboard.<domain>/api/signup-handoff?code=sgh_…`: the single admin host's handoff route. */
export function handoffUrlFor(code: string): string {
    return `${adminOrigin()}/api/signup-handoff?code=${encodeURIComponent(code)}`;
}

/** The E2 refusal of a slug as the E5 error (409 for taken, 422 for every rule). */
export function slugRefusal(verdict: SignupSlugAvailability): SignupError {
    const meta = { field: "slug", slug: verdict.slug, reason: verdict.reason, suggestions: verdict.suggestions };
    if (verdict.reason === "taken") return new SignupError(409, "E_SLUG_TAKEN", "This address is taken.", meta);
    if (verdict.reason === "reserved") return new SignupError(422, "E_SLUG_RESERVED", "This address is reserved.", meta);
    if (verdict.reason === "blocked") return new SignupError(422, "E_SLUG_BLOCKED", "This address cannot be used.", meta);
    return new SignupError(422, "E_SLUG_INVALID", "This address is not valid.", meta);
}

/** A provisioning failure that raced past the pre-checks, as the E5 error. */
export function provisioningRefusal(err: ProvisioningError, slug: string): SignupError {
    if (err instanceof SlugTaken) return slugRefusal({ slug, available: false, reason: "taken", suggestions: [] });
    if (err instanceof SlugReserved) return slugRefusal({ slug, available: false, reason: "reserved", suggestions: [] });
    if (err instanceof SlugInvalid) return slugRefusal({ slug, available: false, reason: "invalid", suggestions: [] });
    if (err instanceof PlanArchived) return new SignupError(422, "E_PLAN_ARCHIVED", "This plan is no longer offered.");
    if (err instanceof PlanNotFound) return signupPaused();
    return new SignupError(422, err.code, err.message, { field: err.field });
}

function expired(): SignupError {
    return new SignupError(410, "E_VERIFICATION_EXPIRED", "Your phone verification expired. Start again.");
}

async function verificationUsed(phone: string): Promise<SignupError> {
    return new SignupError(409, "E_VERIFICATION_USED", "This verification was already used.", {
        existing_shops: await existingShopsFor(phone),
    });
}

/** 403 `E_SIGNUP_SHOP_CAP` with the shops the phone's account can sign in to instead. */
async function shopCapRefusal(phone: string, usage: AccountShopUsage): Promise<SignupError> {
    return new SignupError(403, "E_SIGNUP_SHOP_CAP", "This account already has the most shops it can open.", {
        limit: usage.max,
        used: usage.used,
        existing_shops: await existingShopsFor(phone),
    });
}

/**
 * 403 `E_SIGNUP_SHOP_UNAVAILABLE`: the phone's account does not belong to that shop (or the shop does not
 * exist; the answer is the same), with the shops it can enter.
 */
async function shopUnavailable(phone: string): Promise<SignupError> {
    return new SignupError(403, "E_SIGNUP_SHOP_UNAVAILABLE", "This number cannot enter that shop.", {
        existing_shops: await existingShopsFor(phone),
    });
}

/** The cap usage of the account holding `phone` verified; `null` when no account holds it (a new one starts at zero). */
async function capUsageFor(phone: string): Promise<AccountShopUsage | null> {
    const accountId = await AccountDirectory.verifiedPhoneHolder(phone);
    return accountId === null ? null : AccountDirectory.shopUsage(accountId);
}

/** The plan self-serve shops start on: the default one, else the first live plan in catalogue order. */
export async function signupPlanKey(): Promise<string | null> {
    const row = (await admin()
        .from("plans")
        .whereNull("archived_at")
        .orderBy("is_default", "desc")
        .orderBy("sort_order", "asc")
        .orderBy("id", "asc")
        .select("key")
        .first()) as { key: string } | null;
    return row?.key ?? null;
}

/**
 * Writes (or rewrites) the failed ledger row for an attempt. A completed row with the same key is
 * never touched. Best-effort: a ledger hiccup must not replace the visitor's real error.
 */
async function recordFailure(input: SignupCreateInput, phone: string, verificationId: number | null, code: string) {
    const fields = ledgerFields({ slug: input.slug, phone });
    try {
        await admin().rawQuery(
            `INSERT INTO signups (idempotency_key, verification_id, phone, email, slug, status, error_code, ref, ip_hash, ua_hash, utm, terms_version)
             VALUES (?, ?, ?, ?, ?, 'failed', ?, ?, ?, ?, ?, ?)
             ON CONFLICT (idempotency_key) DO UPDATE SET
                 slug = EXCLUDED.slug, error_code = EXCLUDED.error_code, updated_at = now()
             WHERE signups.status = 'failed'`,
            [
                input.idempotencyKey,
                verificationId,
                fields.phone,
                input.email?.trim() || null,
                fields.slug,
                code.slice(0, 48),
                signupRef(input.ref),
                clientHash("ip", input.ip),
                clientHash("ua", input.userAgent),
                input.utm ? JSON.stringify(input.utm) : null,
                input.termsVersion ?? null,
            ] as never,
        );
    } catch (error) {
        logger.warn({ err: String(error), code }, "signup ledger write failed");
    }
    recordSignupResult(code);
}

/**
 * Spends the `svt_` token on `trx`, or answers `false` when another request got there first. Inside the
 * caller's transaction, so a failure after it leaves the token usable.
 */
async function consumeToken(trx: TransactionClientContract, verificationId: number, now: DateTime): Promise<boolean> {
    const consumed = await trx
        .from("signup_verifications")
        .where("id", verificationId)
        .whereNull("token_consumed_at")
        .where("token_expires_at", ">", now.toJSDate())
        .update({ token_consumed_at: now.toJSDate() })
        .returning(["id"]);
    return consumed.length > 0;
}

interface CompletedSignup {
    tenant_id: number | string | null;
    verification_id: number | string | null;
    phone: string;
}

/**
 * Stamps a self-serve shop: merges `attributes` (the `signup` provenance key trial expiry and the
 * console read) into `tenants.attributes` and, when `review` is set, holds the storefront for
 * review (maintenance on, `attributes.pause.reason = "signup_review"`, a `maintenance_on`
 * lifecycle event). Shared by marketing signup and shop creation from the switcher.
 */
export async function stampSelfServe(
    trx: TransactionClientContract,
    tenantId: number,
    attributes: Record<string, unknown>,
    review: boolean,
    now: DateTime,
): Promise<void> {
    const merged: Record<string, unknown> = { ...attributes };
    const patch: Record<string, unknown> = { updated_at: now.toJSDate() };
    if (review) {
        merged.pause = { reason: "signup_review", at: now.toISO() };
        patch.maintenance_mode = true;
        patch.maintenance_message = SIGNUP_REVIEW_MESSAGE;
        await trx.table("tenant_lifecycle_events").insert({
            tenant_id: tenantId,
            kind: "maintenance_on",
            from_status: "active",
            to_status: "active",
            metadata: JSON.stringify({ message: SIGNUP_REVIEW_MESSAGE, reason: "signup_review" }),
            occurred_at: now.toJSDate(),
        });
    }
    await trx
        .from("tenants")
        .where("id", tenantId)
        .update({ ...patch, attributes: trx.raw("attributes || ?::jsonb", [JSON.stringify(merged)]) });
}

/** Runs `work` alone for this token: a second concurrent request is 409 `E_SIGNUP_IN_PROGRESS`. */
async function withTokenLock<T>(token: string, work: () => Promise<T>): Promise<T> {
    const [acquired, result] = await lock.createLock(`signup:${verificationTokenHash(token)}`, "30s").runImmediately(work);
    if (!acquired) throw new SignupError(409, "E_SIGNUP_IN_PROGRESS", "Your request is already being processed.");
    return result as T;
}

export const SignupService = {
    async create(input: SignupCreateInput, mode: SignupMode = signupConfig().mode): Promise<SignupCreateResult> {
        if (mode === "closed") throw signupPaused();
        return withTokenLock(input.verificationToken, () => this.createLocked(input, mode));
    },

    /**
     * `POST /api/v1/signup/enter`: instead of making another shop, the person who just proved a phone
     * enters one its account already belongs to, without a second code. The token rules are the ones of
     * {@link create}; the membership is read again on the spending transaction, so a refusal of any
     * kind leaves the token usable and only a minted handoff spends it.
     */
    async enter(input: { verificationToken: string; shop: string }): Promise<{ handoffUrl: string }> {
        return withTokenLock(input.verificationToken, async () => {
            try {
                const handoffUrl = await this.enterLocked(input);
                recordSignupResult("entered");
                return { handoffUrl };
            } catch (error) {
                if (error instanceof SignupError) recordSignupResult(error.code);
                throw error;
            }
        });
    },

    async enterLocked(input: { verificationToken: string; shop: string }): Promise<string> {
        const verification = await SignupVerificationService.peekToken(input.verificationToken);
        if (!verification) throw expired();
        if (verification.tokenConsumed) throw await verificationUsed(verification.phone);
        if (verification.tokenExpired) throw expired();

        const slug = input.shop.trim().toLowerCase();
        const outcome = await admin().transaction(async (trx) => {
            const membership = (await membershipsOfPhone(verification.phone, trx)).find((entry) => entry.shop.slug === slug);
            if (!membership) return "unavailable" as const;
            if (!(await consumeToken(trx, verification.id, DateTime.utc()))) return "used" as const;
            return mintHandoff(trx, membership.shop.id, membership.membershipId);
        });
        if (outcome === "unavailable") throw await shopUnavailable(verification.phone);
        if (outcome === "used") throw await verificationUsed(verification.phone);
        logger.info({ slug, phone: maskRecipient(verification.phone) }, "signup: entered an existing shop");
        return handoffUrlFor(outcome.code);
    },

    async createLocked(input: SignupCreateInput, mode: SignupMode): Promise<SignupCreateResult> {
        const verification = await SignupVerificationService.peekToken(input.verificationToken);

        const previous = (await admin()
            .from("signups")
            .where("idempotency_key", input.idempotencyKey)
            .where("status", "completed")
            .select("tenant_id", "verification_id", "phone")
            .first()) as CompletedSignup | null;
        if (previous) {
            if (verification && Number(previous.verification_id) === verification.id && previous.tenant_id !== null) {
                /**
                 * The replay is for the double-click / retry window only: once the token's 20-minute
                 * TTL is over, a stale token + key must not keep minting owner logins.
                 */
                if (verification.tokenExpired) {
                    recordSignupResult("E_VERIFICATION_EXPIRED");
                    throw expired();
                }
                return this.replay(Number(previous.tenant_id), previous.phone);
            }
            throw new SignupError(409, "E_IDEMPOTENCY_CONFLICT", "This request key belongs to another signup.");
        }

        if (!verification) {
            recordSignupResult("E_VERIFICATION_EXPIRED");
            throw expired();
        }
        if (verification.tokenConsumed) {
            recordSignupResult("E_VERIFICATION_USED");
            throw await verificationUsed(verification.phone);
        }
        if (verification.tokenExpired) {
            await recordFailure(input, verification.phone, verification.id, "E_VERIFICATION_EXPIRED");
            throw expired();
        }

        const phone = verification.phone;
        const verdict = await checkSignupSlug(input.slug);
        if (!verdict.available) {
            const refusal = slugRefusal(verdict);
            await recordFailure(input, phone, verification.id, refusal.code);
            throw refusal;
        }

        const config = signupConfig();
        const usage = await capUsageFor(phone);
        if (usage && usage.used >= usage.max) {
            const refusal = await shopCapRefusal(phone, usage);
            await recordFailure(input, phone, verification.id, refusal.code);
            throw refusal;
        }

        const planKey = await signupPlanKey();
        if (!planKey) {
            logger.error("signup refused: no live plan to start a shop on");
            await recordFailure(input, phone, verification.id, "E_SIGNUP_PAUSED");
            throw signupPaused();
        }

        try {
            return await this.provision(input, { ...verification, phone }, verdict.slug, planKey, mode, config.trialDays);
        } catch (error) {
            if (error instanceof SignupError) {
                await recordFailure(input, phone, verification.id, error.code);
                throw error;
            }
            if (error instanceof ProvisioningError) {
                const refusal = provisioningRefusal(error, verdict.slug);
                await recordFailure(input, phone, verification.id, refusal.code);
                throw refusal;
            }
            await recordFailure(input, phone, verification.id, "E_PROVISION_FAILED");
            throw error;
        }
    },

    async provision(
        input: SignupCreateInput,
        verification: PeekedVerification,
        slug: string,
        planKey: string,
        mode: SignupMode,
        trialDays: number,
    ): Promise<SignupCreateResult> {
        const email = input.email?.trim().toLowerCase() || null;
        const shopName = input.shopName.trim();
        const now = DateTime.utc();
        const ipHash = clientHash("ip", input.ip);
        const uaHash = clientHash("ua", input.userAgent);
        const ref = signupRef(input.ref);
        const stamp = await sampleStamp(input);

        const outcome = await admin().transaction(async (trx) => {
            /**
             * The per-token lock does not stop two live tokens of one phone racing: the per-phone lock
             * serialises the account resolution (one account per phone), and the cap is re-counted
             * under the account's shop lock, which every shop creation of that account takes.
             */
            await trx.rawQuery("SELECT pg_advisory_xact_lock(hashtext(?))", [`signup:phone:${verification.phone}`]);
            const account = await AccountService.resolveForSignup(trx, {
                verifiedPhone: verification.phone,
                email,
                password: input.password || null,
            });
            await lockAccountShops(trx, account.accountId);
            const usage = await AccountDirectory.shopUsage(account.accountId, trx);
            if (usage.used >= usage.max) throw await shopCapRefusal(verification.phone, usage);

            if (!(await consumeToken(trx, verification.id, now))) throw await verificationUsed(verification.phone);

            const provisioned = await new TenantProvisioningService().provisionInTrx(trx, {
                slug,
                name: shopName,
                planKey,
                currencyCode: SIGNUP_CURRENCY,
                ownerAccountId: account.accountId,
                createdByAccountId: account.accountId,
                branding: kindBranding(input.shopKind),
                billing: { trialDays, setupFee: 0, billingPhone: verification.phone, billingEmail: email },
            });

            await trx.rawQuery(
                `INSERT INTO signups (idempotency_key, verification_id, phone, email, slug, tenant_id, status, ref, ip_hash, ua_hash, utm, terms_version)
                 VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?)
                 ON CONFLICT (idempotency_key) DO UPDATE SET
                     verification_id = EXCLUDED.verification_id, slug = EXCLUDED.slug, tenant_id = EXCLUDED.tenant_id,
                     email = EXCLUDED.email, status = 'completed', error_code = NULL, updated_at = now()
                 WHERE signups.status = 'failed'`,
                [
                    input.idempotencyKey,
                    verification.id,
                    verification.phone,
                    email,
                    slug,
                    provisioned.id,
                    ref,
                    ipHash,
                    uaHash,
                    input.utm ? JSON.stringify(input.utm) : null,
                    input.termsVersion ?? null,
                ] as never,
            );

            const attributes: Record<string, unknown> = {
                signup: {
                    source: "self_serve",
                    at: now.toISO(),
                    mode,
                    ref,
                    ip_hash: ipHash,
                    ua_hash: uaHash,
                    utm: input.utm ?? null,
                    terms_version: input.termsVersion ?? null,
                    ...stamp.signup,
                },
                ...stamp.samples,
            };
            await stampSelfServe(trx, provisioned.id, attributes, mode === "review", now);

            const subscription = (await trx
                .from("subscriptions")
                .where("id", provisioned.subscriptionId)
                .select("trial_ends_at")
                .first()) as {
                trial_ends_at: Date | string | null;
            } | null;
            const handoff = await mintHandoff(trx, provisioned.id, provisioned.ownerUserId);
            return { provisioned, handoff, trialEndsAt: subscription?.trial_ends_at ?? null };
        });

        const tenantId = outcome.provisioned.id;
        await PlatformAudit.record(null, {
            action: "tenant.signup",
            entityKind: "tenant",
            entityId: tenantId,
            tenantId,
            payload: { slug, plan_key: planKey, mode, ref, trial_days: trialDays, email_set: Boolean(email) },
        }).catch((error: unknown) => logger.warn({ err: String(error), tenantId }, "signup audit write failed"));
        recordSignupResult("completed");
        void notifyNewSignupLater({ tenantId, slug, name: shopName, phone: verification.phone, mode, ref });
        logger.info({ tenantId, slug, phone: maskRecipient(verification.phone), mode }, "self-serve shop created");
        const samples = await SampleDataService.ensure(tenantId);

        return {
            replayed: false,
            tenant: { id: tenantId, slug, name: shopName },
            shopUrl: shopUrlFor(slug),
            adminUrl: adminShopUrl(slug),
            handoffUrl: handoffUrlFor(outcome.handoff.code),
            handoffExpiresAt: outcome.handoff.expiresAt,
            trialEndsAt: toDateOnly(outcome.trialEndsAt),
            status: mode === "review" ? "pending_review" : "active",
            samples,
        };
    },

    /** The stored shop of a completed key, with a fresh handoff for the owner membership of the phone's account. */
    async replay(tenantId: number, phone: string): Promise<SignupCreateResult> {
        const tenant = (await admin()
            .from("tenants")
            .where("id", tenantId)
            .whereNull("deleted_at")
            .select("id", "slug", "name", "maintenance_mode")
            .first()) as { id: number | string; slug: string; name: string; maintenance_mode: boolean } | null;
        const accountId = tenant ? await AccountDirectory.verifiedPhoneHolder(phone) : null;
        const membership = accountId === null ? null : await ShopMembers.membershipOf(tenantId, accountId, admin());
        const owner = membership && membership.role === "owner" ? { id: membership.userId } : null;
        if (!tenant || !owner) throw expired();

        const slug = String(tenant.slug);
        const { handoff, trialEndsAt } = await admin().transaction(async (trx) => {
            const minted = await mintHandoff(trx, tenantId, Number(owner.id));
            const sub = (await trx
                .from("subscriptions")
                .where("tenant_id", tenantId)
                .orderBy("id", "desc")
                .select("trial_ends_at")
                .first()) as {
                trial_ends_at: Date | string | null;
            } | null;
            return { handoff: minted, trialEndsAt: sub?.trial_ends_at ?? null };
        });
        recordSignupResult("replayed");
        const samples = await SampleDataService.ensure(tenantId);
        return {
            replayed: true,
            tenant: { id: tenantId, slug, name: tenant.name },
            shopUrl: shopUrlFor(slug),
            adminUrl: adminShopUrl(slug),
            handoffUrl: handoffUrlFor(handoff.code),
            handoffExpiresAt: handoff.expiresAt,
            trialEndsAt: toDateOnly(trialEndsAt),
            status: tenant.maintenance_mode ? "pending_review" : "active",
            samples,
        };
    },
};

/** A `date` column as `YYYY-MM-DD` whether the driver hands back a string or a Date. */
export function toDateOnly(value: Date | string | null): string | null {
    if (value === null) return null;
    if (typeof value === "string") return value.slice(0, 10);
    return DateTime.fromJSDate(value).toFormat("yyyy-MM-dd");
}
