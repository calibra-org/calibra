import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import type { MemberRole } from "#authz/roles";
import type { StaffMode, UnverifiedClientMode } from "#services/ai/grant_types";

/**
 * The owner's AI policy and budget defaults (`docs/mcp.md` §3.4 `ai_policies`, §7.4). A shop without
 * an `ai_policies` row has exactly {@link AI_POLICY_DEFAULTS}, which MUST equal the column defaults of
 * `1750047500000_create_ai_policy_tables.ts` (staff default to `read`).
 */

export interface AiPolicyValues {
    enabled: boolean;
    staffMode: StaffMode;
    selfApprove: boolean;
    unverifiedClients: UnverifiedClientMode;
    mediaImportHosts: readonly string[];
    /** `null` = the code defaults ({@link AI_BUDGET_DEFAULTS}); otherwise a partial override per role. */
    budgets: AiBudgetOverrides | null;
}

export const AI_POLICY_DEFAULTS: Readonly<AiPolicyValues> = Object.freeze({
    enabled: true,
    staffMode: "read",
    selfApprove: false,
    unverifiedClients: "owners_admins",
    mediaImportHosts: Object.freeze([]) as readonly string[],
    budgets: null,
});

/** At most this many hosts in `media_import_hosts` (§4.4). */
export const MEDIA_IMPORT_HOSTS_MAX = 20;

/**
 * Every v1 budget metric (§7.4). `ai_budget_usage.metric` holds the counter metrics; the others are
 * per-request or per-plan caps compared without a counter. Phase 2 adds `refund_daily_max_rial` and
 * `messages_per_day`.
 */
export const AI_BUDGET_METRICS = [
    "price_drift_max_pct",
    "products_touched_per_day",
    "bulk_items_max",
    "bulk_items_per_day",
    "coupon_max_percent",
    "coupon_max_fixed_rial",
    "trash_per_day",
    "customer_rows_per_day",
    "customer_export_max_rows",
    "writes_per_day",
] as const;
export type AiBudgetMetric = (typeof AI_BUDGET_METRICS)[number];

/** The metrics counted per member and day in `ai_budget_usage`. */
export const AI_BUDGET_COUNTERS = [
    "products_touched_per_day",
    "bulk_items_per_day",
    "trash_per_day",
    "customer_rows_per_day",
    "writes_per_day",
] as const satisfies readonly AiBudgetMetric[];

export type AiBudgetLimits = Readonly<Record<AiBudgetMetric, number>>;
export type AiBudgetOverrides = Partial<Record<MemberRole, Partial<Record<AiBudgetMetric, number>>>>;

/** What going over a budget does (§7.4). */
export type AiBudgetOverflow = "tier3" | "plan_required" | "export_plan" | "hard" | "refuse_until_tomorrow";

export const AI_BUDGET_OVERFLOW: Readonly<Record<AiBudgetMetric, AiBudgetOverflow>> = {
    price_drift_max_pct: "tier3",
    products_touched_per_day: "plan_required",
    bulk_items_max: "tier3",
    bulk_items_per_day: "tier3",
    coupon_max_percent: "tier3",
    coupon_max_fixed_rial: "tier3",
    trash_per_day: "tier3",
    customer_rows_per_day: "export_plan",
    customer_export_max_rows: "hard",
    writes_per_day: "refuse_until_tomorrow",
};

/** The default limits per role (§7.4). A staff value never exceeds the admin value. */
export const AI_BUDGET_DEFAULTS: Readonly<Record<MemberRole, AiBudgetLimits>> = {
    owner: {
        price_drift_max_pct: 30,
        products_touched_per_day: 100,
        bulk_items_max: 500,
        bulk_items_per_day: 2000,
        coupon_max_percent: 50,
        coupon_max_fixed_rial: 20_000_000,
        trash_per_day: 50,
        customer_rows_per_day: 500,
        customer_export_max_rows: 5000,
        writes_per_day: 2000,
    },
    admin: {
        price_drift_max_pct: 30,
        products_touched_per_day: 100,
        bulk_items_max: 500,
        bulk_items_per_day: 2000,
        coupon_max_percent: 50,
        coupon_max_fixed_rial: 20_000_000,
        trash_per_day: 50,
        customer_rows_per_day: 500,
        customer_export_max_rows: 5000,
        writes_per_day: 2000,
    },
    staff: {
        price_drift_max_pct: 15,
        products_touched_per_day: 50,
        bulk_items_max: 100,
        bulk_items_per_day: 300,
        coupon_max_percent: 20,
        coupon_max_fixed_rial: 5_000_000,
        trash_per_day: 10,
        customer_rows_per_day: 200,
        customer_export_max_rows: 1000,
        writes_per_day: 500,
    },
};

/**
 * Hard ceilings no owner setting can exceed, and that approval cannot lift (§7.4). Metrics without an
 * entry here have no ceiling beyond their default.
 */
export const AI_BUDGET_HARD_CEILINGS: Readonly<Partial<Record<AiBudgetMetric, number>>> = {
    bulk_items_max: 5000,
    bulk_items_per_day: 10_000,
    coupon_max_percent: 100,
};

/** The effective limits for `role` under `overrides` (the policy's `budgets`), clamped to the ceilings. */
export function budgetLimitsFor(role: MemberRole, overrides: AiBudgetOverrides | null): AiBudgetLimits {
    const out = { ...AI_BUDGET_DEFAULTS[role] } as Record<AiBudgetMetric, number>;
    const mine = overrides?.[role] ?? {};
    for (const metric of AI_BUDGET_METRICS) {
        const value = mine[metric];
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) out[metric] = value;
        const ceiling = AI_BUDGET_HARD_CEILINGS[metric];
        if (ceiling !== undefined) out[metric] = Math.min(out[metric], ceiling);
    }
    return out;
}

interface AiPolicyRow {
    enabled: boolean;
    staff_mode: StaffMode;
    self_approve: boolean;
    unverified_clients: UnverifiedClientMode;
    media_import_hosts: unknown;
    budgets: unknown;
}

function asHosts(value: unknown): readonly string[] {
    const list = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
    return Array.isArray(list) ? list.filter((host): host is string => typeof host === "string") : [];
}

function asBudgets(value: unknown): AiBudgetOverrides | null {
    const parsed = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as AiBudgetOverrides) : null;
}

/**
 * The AI policy of shop `tenantId`, read on `client` with an explicit `tenant_id` filter (right on the
 * request transaction and on `postgres_admin`); {@link AI_POLICY_DEFAULTS} when the shop has no row.
 */
export async function loadAiPolicy(client: QueryClientContract, tenantId: bigint | number | string): Promise<AiPolicyValues> {
    const row = (await client
        .from("ai_policies")
        .where("tenant_id", String(tenantId))
        .select("enabled", "staff_mode", "self_approve", "unverified_clients", "media_import_hosts", "budgets")
        .first()) as AiPolicyRow | null;
    if (!row) return { ...AI_POLICY_DEFAULTS };
    return {
        enabled: row.enabled,
        staffMode: row.staff_mode,
        selfApprove: row.self_approve,
        unverifiedClients: row.unverified_clients,
        mediaImportHosts: asHosts(row.media_import_hosts),
        budgets: asBudgets(row.budgets),
    };
}

/**
 * The access a grant really has: its stored access, capped for staff by the owner's `staff_mode`
 * (`read` and `off` both cap to `read`; `off` is refused by the guard). Owners and admins are capped
 * only by their role, which the route gates enforce.
 */
export function effectiveGrantAccess(
    access: "read" | "read_write",
    role: MemberRole,
    staffMode: StaffMode,
): "read" | "read_write" {
    if (role === "staff" && staffMode !== "read_write") return "read";
    return access;
}

/** Today's date in the shop's budget clock (Asia/Tehran), `YYYY-MM-DD`. */
export function budgetDay(at: Date = new Date()): string {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: AI_BUDGET_TIMEZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(at);
}

/** The clock of every AI budget day (§7.4). */
export const AI_BUDGET_TIMEZONE = "Asia/Tehran";
