import type Plan from "#models/plan";

/** Per-plan usage counts the console shows beside each plan row. */
export interface PlanCounts {
    tenantCount: number;
    activeSubscriptionCount: number;
}

/**
 * Implied yearly discount vs paying monthly for 12 months, as a whole percent — `1 − yearly / (12 ×
 * monthly)`. Null when either price is 0 (free / unpriced) since a "discount" is meaningless there.
 */
export function yearlyDiscountPct(monthly: number, yearly: number): number | null {
    if (monthly <= 0 || yearly <= 0) return null;
    return Math.round((1 - yearly / (12 * monthly)) * 100);
}

/** Wire shape for a control-plane plan tier. Money is integer Rial minor units; `limits` is the jsonb bag as stored. */
export function toPlan(plan: Plan, counts: PlanCounts = { tenantCount: 0, activeSubscriptionCount: 0 }) {
    const monthly = Number(plan.monthlyPrice);
    const yearly = Number(plan.yearlyPrice);
    return {
        id: Number(plan.id),
        key: plan.key,
        name: plan.name,
        description: plan.description ?? null,
        monthly_price: monthly,
        yearly_price: yearly,
        yearly_discount_pct: yearlyDiscountPct(monthly, yearly),
        setup_fee: Number(plan.setupFee),
        trial_days: Number(plan.trialDays),
        db_tier: plan.dbTier,
        is_default: plan.isDefault,
        limits: plan.limits ?? {},
        sort_order: Number(plan.sortOrder),
        archived_at: plan.archivedAt?.toISO() ?? null,
        tenant_count: counts.tenantCount,
        active_subscription_count: counts.activeSubscriptionCount,
    };
}
