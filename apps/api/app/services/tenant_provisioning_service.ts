import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import {
    OwnerContactMissing,
    PlanArchived,
    PlanNotFound,
    SlugInvalid,
    SlugReserved,
    SlugTaken,
} from "#exceptions/provisioning_errors";
import User from "#models/user";
import { normalizeIranianMobile } from "#services/messaging/phone";
import type { BillingCycle } from "#services/platform/billing_dates";
import { shopDomainSuffix } from "#services/platform/domain_suffixes";
import { InvoiceService } from "#services/platform/invoice_service";
import { generateTemporaryPassword } from "#services/platform/owner_credentials_service";
import { isReservedSlug } from "#services/platform/reserved_slugs";
import { SubscriptionService } from "#services/platform/subscription_service";
import { CARRIERS } from "#services/shipping/carriers";
import { DEFAULT_WORKING_DAYS } from "#services/shipping/delivery_estimate";
import { type BrandingSettingsInput, brandingSettingRows } from "#services/storefront_branding_service";
import { DEFAULT_STOREFRONT_TEMPLATE } from "#services/storefront_templates";
import { runWithTenant } from "#services/tenant_context";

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

/** The slug format every shop label follows (same rule as `tenant_validator`). */
const SLUG_FORMAT = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The unique indexes a racing create of the same slug hits. */
const SLUG_UNIQUE_CONSTRAINTS = new Set(["tenants_slug_unique", "tenant_domains_domain_unique"]);

/** The plan columns provisioning reads. */
interface PlanRow {
    id: number | string;
    db_tier: string;
    trial_days?: number | string | null;
    setup_fee?: number | string | null;
}

/** What {@link TenantProvisioningService.provisionInTrx} has checked before it writes anything. */
interface CheckedProvision {
    slug: string;
    domain: string;
    ownerEmail: string | null;
    ownerPhone: string | null;
    ownerPassword: string;
    generatedPassword: string | null;
    plan: PlanRow;
    now: string;
}

/**
 * The canonical slug and owner contact, or a typed error. Emails are lowercased; phones are stored
 * in the local `09…` form when they are an Iranian mobile (so phone login finds the owner however
 * the operator typed it), else as typed.
 */
export function normalizeProvisionInput(input: ProvisionInput): {
    slug: string;
    ownerEmail: string | null;
    ownerPhone: string | null;
} {
    const slug = input.slug.toLowerCase().trim();
    if (isReservedSlug(slug)) throw new SlugReserved(slug);
    if (!SLUG_FORMAT.test(slug)) throw new SlugInvalid(slug);
    const ownerEmail = input.ownerEmail?.trim().toLowerCase() || null;
    const typedPhone = input.ownerPhone?.trim() || null;
    const ownerPhone = typedPhone ? (normalizeIranianMobile(typedPhone) ?? typedPhone) : null;
    if (!ownerEmail && !ownerPhone) throw new OwnerContactMissing();
    return { slug, ownerEmail, ownerPhone };
}

function isSlugUniqueViolation(err: unknown): boolean {
    const pg = err as { code?: string; constraint?: string } | null;
    return pg?.code === "23505" && SLUG_UNIQUE_CONSTRAINTS.has(pg.constraint ?? "");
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
    /** Whether a slug is a reserved platform label (`#services/platform/reserved_slugs`). */
    static isReservedSlug(slug: string): boolean {
        return isReservedSlug(slug);
    }

    /**
     * Provisions a shop in its own `postgres_admin` transaction (console, CLI, seeders). Throws the
     * typed errors of `#exceptions/provisioning_errors`; any other error is a real failure.
     */
    async provision(input: ProvisionInput): Promise<ProvisionResult> {
        normalizeProvisionInput(input);
        return db.connection("postgres_admin").transaction((trx) => this.provisionInTrx(trx, input));
    }

    /**
     * Provisions a shop on the caller's `postgres_admin` transaction, so a caller can bind more writes
     * to the same commit (self-serve signup consumes its verification token, writes its ledger row
     * and mints the admin handoff in the one transaction). On return the transaction carries
     * `app.current_tenant` = the new tenant, so a tenant-scoped insert that follows gets its
     * `tenant_id` default. Throws the typed errors of `#exceptions/provisioning_errors`; the caller
     * must let the transaction roll back on any throw (a unique violation has already aborted it).
     */
    async provisionInTrx(trx: TransactionClientContract, input: ProvisionInput): Promise<ProvisionResult> {
        const { slug, ownerEmail, ownerPhone } = normalizeProvisionInput(input);

        /**
         * No caller-supplied password → a random one (never a shared default). Seeders and the CLI may
         * still pass an explicit password for reproducible demo logins.
         */
        const generatedPassword = input.ownerPassword ? null : generateTemporaryPassword();
        const ownerPassword = input.ownerPassword ?? (generatedPassword as string);

        const now = DateTime.utc().toSQL()!;
        const plan = (await trx.from("plans").where("key", input.planKey).first()) as (PlanRow & { archived_at: unknown }) | null;
        if (!plan) throw new PlanNotFound(input.planKey);
        if (plan.archived_at) throw new PlanArchived(input.planKey);

        const suffix = input.domainSuffix ?? shopDomainSuffix();
        const domain = `${slug}.${suffix}`;
        const taken = await trx
            .from("tenants")
            .where("slug", slug)
            .select(trx.raw("1"))
            .union((sub) => sub.from("tenant_domains").where("domain", domain).select(trx.raw("1")))
            .first();
        if (taken) throw new SlugTaken(slug);

        try {
            return await this.insertTenant(trx, input, {
                slug,
                domain,
                ownerEmail,
                ownerPhone,
                ownerPassword,
                generatedPassword,
                plan,
                now,
            });
        } catch (err) {
            /** A create that raced past the check above: one of the two unique slug/subdomain indexes fired. */
            if (isSlugUniqueViolation(err)) throw new SlugTaken(slug);
            throw err;
        }
    }

    /** The writes of {@link provisionInTrx} once the input and the plan have been checked. */
    private async insertTenant(
        trx: TransactionClientContract,
        input: ProvisionInput,
        p: CheckedProvision,
    ): Promise<ProvisionResult> {
        const { slug, domain, ownerEmail, ownerPhone, ownerPassword, generatedPassword, plan, now } = p;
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

        await trx.table("tenant_domains").insert({
            tenant_id: tenantId,
            domain,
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
            billingEmail: billing.billingEmail ?? ownerEmail,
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
            if (ownerEmail) user.email = ownerEmail;
            if (ownerPhone) user.phone = ownerPhone;
            user.passwordHash = ownerPassword;
            user.role = "admin";
            /** The provisioned admin is the shop's first owner (more are added from the console). */
            user.isShopOwner = true;
            user.locale = "fa";
            await user.save();
            return Number(user.id);
        });

        return { id: tenantId, slug, ownerUserId, subscriptionId: subscription.id, setupInvoiceId, generatedPassword };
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
