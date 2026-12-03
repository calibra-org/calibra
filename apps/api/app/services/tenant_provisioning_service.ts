import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import User from "#models/user";
import type { BillingCycle } from "#services/platform/billing_dates";
import { shopDomainSuffix } from "#services/platform/domain_suffixes";
import { InvoiceService } from "#services/platform/invoice_service";
import { generateTemporaryPassword } from "#services/platform/owner_credentials_service";
import { SubscriptionService } from "#services/platform/subscription_service";
import { CARRIERS } from "#services/shipping/carriers";
import { DEFAULT_WORKING_DAYS } from "#services/shipping/delivery_estimate";
import { type BrandingSettingsInput, brandingSettingRows } from "#services/storefront_branding_service";
import { DEFAULT_STOREFRONT_TEMPLATE } from "#services/storefront_templates";
import { runWithTenant } from "#services/tenant_context";

/**
 * Slugs that must never become a tenant — they collide with platform/system subdomains
 * (`admin.raayti.ir`, `api.raayti.ir`, …) or reserved hostnames.
 */
const RESERVED_SLUGS = new Set([
    "www",
    "admin",
    "api",
    "app",
    "apps",
    "console",
    "dashboard",
    "platform",
    "shops",
    "shop",
    "store",
    "auth",
    "login",
    "static",
    "cdn",
    "assets",
    "media",
    "mail",
    "smtp",
    "ftp",
    "blog",
    "help",
    "support",
    "status",
    "errors",
    "docs",
    "billing",
    "internal",
    "system",
]);

export interface ProvisionInput {
    slug: string;
    name: string;
    planKey: string;
    currencyCode: string;
    ownerEmail?: string | null;
    ownerPhone?: string | null;
    ownerPassword?: string | null;
    /** Initial branding overrides (palette / tagline / logo). Unset tokens fall back to the defaults. */
    branding?: BrandingSettingsInput;
    /** Storefront locale + initial template. Default to Persian / `bazaar` (`DEFAULT_STOREFRONT_TEMPLATE`) when unset. */
    primaryLocale?: string;
    templateKey?: string;
    /** Hostname suffix for the auto-created subdomain. Defaults to `SHOP_DOMAIN_SUFFIX` (`raayti.com`). */
    domainSuffix?: string;
    /** Subscription terms. Unset fields fall back to the plan (trial days) and the owner (billing email). */
    billing?: ProvisionBillingInput;
}

export interface ProvisionBillingInput {
    billingCycle?: BillingCycle;
    /** Defaults to the plan's `trial_days`. */
    trialDays?: number;
    priceOverride?: number | null;
    /** Defaults to the owner email. */
    billingEmail?: string | null;
    billingName?: string | null;
    billingPhone?: string | null;
    /** One-off setup fee (Rial minor units); defaults to the plan's `setup_fee`. 0 = no setup invoice. */
    setupFee?: number;
}

export interface ProvisionResult {
    id: number;
    slug: string;
    ownerUserId: number;
    subscriptionId: number;
    /** The issued setup-fee invoice, when a setup fee applied. */
    setupInvoiceId: number | null;
    /**
     * The generated owner password, present only when the caller didn't pass `ownerPassword`. The
     * caller must hand it to the operator exactly once and never log or persist it — only its hash
     * is stored.
     */
    generatedPassword: string | null;
}

/**
 * Creates a tenant end-to-end: the `tenants` row, its primary subdomain, per-tenant defaults (Iran
 * tax class + 9% VAT rate, a fallback shipping zone + an Iran Post (Pishtaz) carrier method with
 * fa/en titles, the core `settings` groups (incl. the Saturday–Thursday dispatch calendar),
 * a cash-on-delivery payment gateway), and the owner shop-admin user — all in one `postgres_admin`
 * transaction. Used by the seeder and (Phase 5) the control-plane API. Also creates the shop's
 * subscription (trial / cycle / custom price from `billing`) so every new tenant is billable.
 *
 * Defaults are seeded inside the tenant's RLS context (`app.current_tenant` set on the transaction)
 * so model-driven inserts stamp `tenant_id` automatically; raw inserts pass it explicitly.
 */
export class TenantProvisioningService {
    static isReservedSlug(slug: string): boolean {
        return RESERVED_SLUGS.has(slug.toLowerCase().trim());
    }

    async provision(input: ProvisionInput): Promise<ProvisionResult> {
        const slug = input.slug.toLowerCase().trim();
        if (TenantProvisioningService.isReservedSlug(slug)) {
            throw new Error(`Tenant slug "${slug}" is reserved.`);
        }
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
            throw new Error(`Tenant slug "${slug}" is invalid (lowercase alphanumerics + single dashes only).`);
        }
        if (!input.ownerEmail && !input.ownerPhone) {
            throw new Error("Tenant owner needs an email or a phone.");
        }

        /**
         * No caller-supplied password → a random one (never a shared default). Seeders and the CLI may
         * still pass an explicit password for reproducible demo logins.
         */
        const generatedPassword = input.ownerPassword ? null : generateTemporaryPassword();
        const ownerPassword = input.ownerPassword ?? (generatedPassword as string);

        return db.connection("postgres_admin").transaction(async (trx) => {
            const now = DateTime.utc().toSQL()!;
            const plan = await trx.from("plans").where("key", input.planKey).first();
            if (!plan) {
                throw new Error(`Plan "${input.planKey}" not found — seed plans first.`);
            }

            const tenantRows = await trx
                .table("tenants")
                .insert({
                    slug,
                    name: input.name,
                    status: "active",
                    plan_id: plan.id,
                    db_tier: plan.db_tier,
                    template_key: input.templateKey ?? DEFAULT_STOREFRONT_TEMPLATE,
                    currency_code: input.currencyCode,
                    primary_locale: input.primaryLocale ?? "fa",
                    created_at: now,
                    updated_at: now,
                })
                .returning(["id"]);
            const tenantId = Number(tenantRows[0].id);

            const suffix = input.domainSuffix ?? shopDomainSuffix();
            await trx.table("tenant_domains").insert({
                tenant_id: tenantId,
                domain: `${slug}.${suffix}`,
                kind: "subdomain",
                is_primary: true,
                tls_status: "pending",
                created_at: now,
                updated_at: now,
            });

            await trx.table("tenant_lifecycle_events").insert({
                tenant_id: tenantId,
                kind: "provisioned",
                to_status: "active",
                occurred_at: now,
            });

            const billing = input.billing ?? {};
            const subscription = await new SubscriptionService().create(trx, {
                tenantId,
                planId: Number(plan.id),
                billingCycle: billing.billingCycle,
                trialDays: billing.trialDays ?? Number(plan.trial_days ?? 0),
                priceOverride: billing.priceOverride ?? null,
                billingEmail: billing.billingEmail ?? input.ownerEmail?.toLowerCase() ?? null,
                billingName: billing.billingName ?? null,
                billingPhone: billing.billingPhone ?? null,
            });

            const setupInvoiceId = await new InvoiceService().issueSetupInvoice(
                trx,
                tenantId,
                billing.setupFee ?? Number(plan.setup_fee ?? 0),
                subscription.id,
            );

            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
            await this.seedDefaults(trx, tenantId, now, input.branding ?? {}, input.name);

            const ownerUserId = await runWithTenant(BigInt(tenantId), trx, async () => {
                const user = new User();
                user.tenantId = tenantId;
                if (input.ownerEmail) user.email = input.ownerEmail.toLowerCase();
                if (input.ownerPhone) user.phone = input.ownerPhone;
                user.passwordHash = ownerPassword;
                user.role = "admin";
                /** The provisioned admin is the shop's first owner (more are added from the console). */
                user.isShopOwner = true;
                user.locale = "fa";
                await user.save();
                return Number(user.id);
            });

            return { id: tenantId, slug, ownerUserId, subscriptionId: subscription.id, setupInvoiceId, generatedPassword };
        });
    }

    /**
     * Seeds the minimal operational defaults every new shop needs. Raw inserts on the admin
     * transaction with explicit `tenant_id` (the GUC is set, but `raayti_admin` bypasses RLS).
     */
    private async seedDefaults(
        trx: TransactionClientContract,
        tenantId: number,
        now: string,
        branding: BrandingSettingsInput,
        name: string,
    ): Promise<void> {
        const taxRows = await trx
            .table("tax_classes")
            .insert({ tenant_id: tenantId, slug: "standard", name: "استاندارد", created_at: now, updated_at: now })
            .returning(["id"]);
        await trx.table("tax_rates").insert({
            tenant_id: tenantId,
            tax_class_id: Number(taxRows[0].id),
            rate: 9,
            label: "VAT",
            created_at: now,
            updated_at: now,
        });

        const zoneRows = await trx
            .table("shipping_zones")
            .insert({ tenant_id: tenantId, name: "Iran", is_fallback: true, created_at: now, updated_at: now })
            .returning(["id"]);
        /**
         * A new shop starts with Iran Post's Pishtaz service — the carrier every Iranian shop can use
         * on day one — titled per locale (never a raw method type such as "Flat rate") with its typical
         * 2–5 business-day transit, so checkout shows a real carrier and an estimated delivery range.
         * The merchant sets the price and adds Tipax, a courier, pickup… from the admin.
         */
        const pishtaz = CARRIERS.post_pishtaz;
        const methodRows = await trx
            .table("shipping_methods")
            .insert({
                tenant_id: tenantId,
                code: "post_pishtaz",
                title_default: pishtaz.title.fa,
                delivery_mode: "carrier",
                carrier_code: "post_pishtaz",
                handling_days: 1,
                dispatch_cutoff: "14:00",
                transit_min_days: pishtaz.transit.min,
                transit_max_days: pishtaz.transit.max,
                created_at: now,
                updated_at: now,
            })
            .returning(["id"]);
        for (const locale of ["fa", "en"] as const) {
            await trx.table("shipping_method_translations").insert({
                tenant_id: tenantId,
                shipping_method_id: Number(methodRows[0].id),
                locale,
                title: pishtaz.title[locale],
                created_at: now,
                updated_at: now,
            });
        }
        await trx.table("shipping_zone_methods").insert({
            tenant_id: tenantId,
            zone_id: Number(zoneRows[0].id),
            method_id: Number(methodRows[0].id),
            created_at: now,
            updated_at: now,
        });

        await trx.table("payment_gateways").insert({
            tenant_id: tenantId,
            code: "cod",
            enabled: true,
            created_at: now,
            updated_at: now,
        });

        const settings = [
            { group_key: "general", key: "shop_name", value: JSON.stringify(name), type: "string" },
            { group_key: "general", key: "primary_locale", value: JSON.stringify("fa"), type: "string" },
            /** Per-tenant SMS sender identity; empty defaults fall back to the `SMS_FROM` env. */
            { group_key: "sms", key: "from_number", value: JSON.stringify(""), type: "string" },
            { group_key: "sms", key: "from_name", value: JSON.stringify(""), type: "string" },
            /** Dispatch calendar for delivery estimates: Saturday–Thursday, Friday off, no holidays yet. */
            { group_key: "shipping", key: "working_days", value: JSON.stringify([...DEFAULT_WORKING_DAYS]), type: "json" },
            { group_key: "shipping", key: "holidays", value: JSON.stringify([]), type: "json" },
            /**
             * Storefront branding (RULE B). The storefront reads this through
             * `GET /api/v1/storefront/tenant` and injects the palette as CSS custom properties.
             * Unset tokens fall back to {@link DEFAULT_PALETTE}.
             */
            ...brandingSettingRows(branding, name).map((row) => ({
                group_key: "branding",
                key: row.key,
                value: JSON.stringify(row.value),
                type: row.type,
            })),
        ];
        for (const setting of settings) {
            await trx.table("settings").insert({
                tenant_id: tenantId,
                group_key: setting.group_key,
                key: setting.key,
                value: setting.value,
                type: setting.type,
                created_at: now,
                updated_at: now,
            });
        }
    }
}
