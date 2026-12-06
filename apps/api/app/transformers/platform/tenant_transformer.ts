import type Plan from "#models/plan";
import type Tenant from "#models/tenant";
import type TenantDomain from "#models/tenant_domain";
import { toIsoDate } from "#services/platform/billing_dates";
import type { HeadlineKpis, TenantUsage } from "#services/platform/fleet_metrics_service";
import { pauseReasonOf, signupSummaryOf } from "#services/platform/signup_console_service";

/**
 * Wire shapes for the control-plane tenant endpoints. Plain functions (no Adonis transformer
 * machinery) — platform responses are hand-built `{ data }` envelopes. Money/usage values are raw
 * integers (storage in bytes, revenue in the tenant's currency minor units); the console formats
 * them. Keys are snake_case to match the platform OpenAPI surface.
 */

/** The current-usage counters shown against a plan's limits on the tenant detail screen. */
export type TenantUsageCounters = TenantUsage;

function planSummary(plan: Plan) {
    return { id: Number(plan.id), key: plan.key, name: plan.name };
}

export function toTenantDomain(domain: TenantDomain, cnameTarget?: string | null) {
    return {
        id: Number(domain.id),
        domain: String(domain.domain),
        kind: domain.kind,
        is_primary: domain.isPrimary,
        tls_status: domain.tlsStatus,
        verified_at: domain.verifiedAt?.toISO() ?? null,
        dns_status: domain.dnsStatus,
        dns_checked_at: domain.dnsCheckedAt?.toISO() ?? null,
        cert_expires_at: domain.certExpiresAt?.toISO() ?? null,
        cert_issuer: domain.certIssuer ?? null,
        last_check_error: domain.lastCheckError ?? null,
        last_checked_at: domain.lastCheckedAt?.toISO() ?? null,
        created_at: domain.createdAt.toISO(),
        ...(cnameTarget !== undefined ? { cname_target: cnameTarget } : {}),
    };
}

/** Denormalized lifecycle state shared by the list row and the detail view. */
function lifecycleOf(tenant: Tenant) {
    return {
        status_reason: tenant.statusReason ?? null,
        suspended_at: tenant.suspendedAt?.toISO() ?? null,
        archived_at: tenant.archivedAt?.toISO() ?? null,
        maintenance_mode: tenant.maintenanceMode,
        maintenance_message: tenant.maintenanceMessage ?? null,
        maintenance_until: tenant.maintenanceUntil?.toISO() ?? null,
        /** Why the system holds the shop in maintenance (`signup_review`, `trial_expired`); null for an operator's. */
        pause_reason: pauseReasonOf(tenant.attributes, tenant.maintenanceMode),
        /** Self-serve provenance (`attributes.signup`); null for a shop provisioned in the console. */
        signup: signupSummaryOf(tenant.attributes),
    };
}

/** Denormalized billing state (written by `BillingStateService`). */
function billingOf(tenant: Tenant) {
    return {
        balance_due: Number(tenant.billingBalanceDue ?? 0),
        overdue_since: toIsoDate(tenant.billingOverdueSince),
        flagged: tenant.billingFlaggedAt !== null && tenant.billingFlaggedAt !== undefined,
        flagged_at: tenant.billingFlaggedAt?.toISO() ?? null,
    };
}

/** Denormalized health (written by `HealthScoreService`); null until the shop is first scored. */
function healthOf(tenant: Tenant) {
    if (tenant.healthComputedAt === null || tenant.healthComputedAt === undefined) return null;
    return {
        score: tenant.healthScore ?? null,
        band: tenant.healthBand ?? "unknown",
        computed_at: tenant.healthComputedAt.toISO(),
    };
}

/** Subscription summary on a fleet row. */
export interface TenantSubscriptionSummary {
    status: string;
    billing_cycle: string;
}

export function toTenantListItem(
    tenant: Tenant,
    primaryDomain: string | null,
    kpis: HeadlineKpis,
    subscription: TenantSubscriptionSummary | null = null,
) {
    return {
        id: Number(tenant.id),
        slug: String(tenant.slug),
        name: tenant.name,
        status: tenant.status,
        ...lifecycleOf(tenant),
        db_tier: tenant.dbTier,
        currency_code: tenant.currencyCode,
        primary_domain: primaryDomain,
        plan: planSummary(tenant.plan),
        created_at: tenant.createdAt.toISO(),
        kpis: {
            orders_30d: kpis.orders,
            revenue_30d: kpis.revenue,
            storage_bytes: kpis.storageBytes,
        },
        /** 14-day daily revenue (oldest → newest, minor units) for the inline row sparkline. */
        spark: kpis.spark,
        billing: billingOf(tenant),
        health: healthOf(tenant),
        last_admin_activity_at: tenant.lastAdminActivityAt?.toISO() ?? null,
        subscription,
    };
}

export function toTenantDetail(tenant: Tenant, domains: TenantDomain[], usage: TenantUsageCounters) {
    return {
        id: Number(tenant.id),
        slug: String(tenant.slug),
        name: tenant.name,
        status: tenant.status,
        db_tier: tenant.dbTier,
        currency_code: tenant.currencyCode,
        ...lifecycleOf(tenant),
        primary_locale: tenant.primaryLocale,
        template_key: tenant.templateKey,
        created_at: tenant.createdAt.toISO(),
        updated_at: tenant.updatedAt.toISO(),
        plan: {
            id: Number(tenant.plan.id),
            key: tenant.plan.key,
            name: tenant.plan.name,
            db_tier: tenant.plan.dbTier,
            limits: tenant.plan.limits ?? {},
        },
        domains: domains.map((d) => toTenantDomain(d)),
        billing: billingOf(tenant),
        health: healthOf(tenant),
        last_admin_activity_at: tenant.lastAdminActivityAt?.toISO() ?? null,
        usage: {
            products: usage.products,
            orders_total: usage.ordersTotal,
            orders_this_month: usage.ordersThisMonth,
            customers_total: usage.customersTotal,
            owners: usage.owners,
            members: usage.members,
            storage_bytes: usage.storageBytes,
        },
    };
}
