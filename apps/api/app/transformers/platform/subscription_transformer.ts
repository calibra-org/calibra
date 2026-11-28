import { addDays } from "#services/platform/billing_dates";
import {
    effectivePrice,
    mrrContribution,
    type PlanPriceRow,
    planPrice,
    type SubscriptionRow,
} from "#services/platform/subscription_service";

/** Raw `subscription_events` row joined with the actor's name. */
export interface SubscriptionEventRow {
    id: string | number;
    kind: string;
    from: Record<string, unknown> | null;
    to: Record<string, unknown> | null;
    note: string | null;
    actor_id: string | number | null;
    actor_name: string | null;
    occurred_at: Date | string;
}

export function toSubscriptionPlan(plan: PlanPriceRow) {
    return {
        id: plan.id,
        key: plan.key,
        name: plan.name,
        monthly_price: plan.monthlyPrice,
        yearly_price: plan.yearlyPrice,
        archived_at: plan.archivedAt,
    };
}

export function toSubscriptionEvent(row: SubscriptionEventRow) {
    return {
        id: Number(row.id),
        kind: row.kind,
        from: row.from ?? null,
        to: row.to ?? null,
        note: row.note ?? null,
        actor:
            row.actor_id === null || row.actor_id === undefined
                ? null
                : { id: Number(row.actor_id), name: String(row.actor_name ?? "") },
        occurred_at: (row.occurred_at instanceof Date ? row.occurred_at : new Date(row.occurred_at)).toISOString(),
    };
}

export interface SubscriptionContext {
    plan: PlanPriceRow;
    pendingPlan: PlanPriceRow | null;
    today: string;
    renewalLeadDays: number;
    /** `current_period_end` of the period already invoiced, when the upcoming invoice exists (M4). */
    nextPeriodInvoiced?: boolean;
}

/**
 * The date the renewal job will issue the next invoice, or null when nothing will be billed:
 * canceled / canceling, auto-invoicing off, or a free next period. When the upcoming period is already
 * invoiced, the one after it is reported.
 */
export function nextInvoiceOn(sub: SubscriptionRow, ctx: SubscriptionContext): string | null {
    if (sub.status === "canceled" || sub.cancelAtPeriodEnd || !sub.autoInvoice) return null;
    const nextPlan = ctx.pendingPlan ?? ctx.plan;
    const nextCycle = sub.pendingBillingCycle ?? sub.billingCycle;
    const nextPrice = sub.priceOverride ?? planPrice(nextPlan, nextCycle);
    if (nextPrice <= 0) return null;
    if (ctx.nextPeriodInvoiced) return null;
    const due = addDays(sub.currentPeriodEnd, -ctx.renewalLeadDays);
    return due < ctx.today ? ctx.today : due;
}

/** Fields shared by the detail (`PlatformSubscription`) and the list row. */
export function toSubscriptionCore(sub: SubscriptionRow, ctx: SubscriptionContext) {
    return {
        id: sub.id,
        tenant_id: sub.tenantId,
        status: sub.status,
        billing_cycle: sub.billingCycle,
        plan: toSubscriptionPlan(ctx.plan),
        pending_plan: ctx.pendingPlan ? toSubscriptionPlan(ctx.pendingPlan) : null,
        pending_billing_cycle: sub.pendingBillingCycle,
        price_override: sub.priceOverride,
        effective_price: effectivePrice(sub, ctx.plan),
        mrr_contribution: mrrContribution(sub, ctx.plan),
        trial_ends_at: sub.trialEndsAt,
        current_period_start: sub.currentPeriodStart,
        current_period_end: sub.currentPeriodEnd,
        next_invoice_on: nextInvoiceOn(sub, ctx),
        cancel_at_period_end: sub.cancelAtPeriodEnd,
        canceled_at: sub.canceledAt,
        auto_invoice: sub.autoInvoice,
        billing_name: sub.billingName,
        billing_email: sub.billingEmail,
        billing_phone: sub.billingPhone,
        notes: sub.notes,
        created_at: sub.createdAt,
        updated_at: sub.updatedAt,
    };
}
