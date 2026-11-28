import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { PlatformError } from "#exceptions/platform_error";
import { addCycle, addDays, type BillingCycle, billingToday, daysBetween, toIsoDate } from "#services/platform/billing_dates";
import { type BillingSettings, BillingSettingsService } from "#services/platform/billing_settings_service";
import { PlatformAudit } from "#services/platform/platform_audit";
import { invalidateTenantResolution } from "#services/platform/tenant_cache";

type Client = QueryClientContract | TransactionClientContract;

function admin() {
    return db.connection("postgres_admin");
}

export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled";

export type SubscriptionEventKind =
    | "created"
    | "plan_changed"
    | "plan_change_scheduled"
    | "cycle_changed"
    | "price_changed"
    | "trial_extended"
    | "trial_converted"
    | "canceled"
    | "reactivated"
    | "status_changed"
    | "period_renewed";

/** A `subscriptions` row with dates normalized to `YYYY-MM-DD`. */
export interface SubscriptionRow {
    id: number;
    tenantId: number;
    planId: number;
    status: SubscriptionStatus;
    billingCycle: BillingCycle;
    priceOverride: number | null;
    trialEndsAt: string | null;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    cancelAtPeriodEnd: boolean;
    canceledAt: string | null;
    autoInvoice: boolean;
    pendingPlanId: number | null;
    pendingBillingCycle: BillingCycle | null;
    billingName: string | null;
    billingPhone: string | null;
    billingEmail: string | null;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface PlanPriceRow {
    id: number;
    key: string;
    name: string;
    monthlyPrice: number;
    yearlyPrice: number;
    dbTier: string;
    archivedAt: string | null;
}

function iso(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    return (value instanceof Date ? value : new Date(String(value))).toISOString();
}

export function subscriptionFromRow(row: Record<string, any>): SubscriptionRow {
    return {
        id: Number(row.id),
        tenantId: Number(row.tenant_id),
        planId: Number(row.plan_id),
        status: row.status,
        billingCycle: row.billing_cycle,
        priceOverride: row.price_override === null || row.price_override === undefined ? null : Number(row.price_override),
        trialEndsAt: toIsoDate(row.trial_ends_at),
        currentPeriodStart: toIsoDate(row.current_period_start)!,
        currentPeriodEnd: toIsoDate(row.current_period_end)!,
        cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
        canceledAt: iso(row.canceled_at),
        autoInvoice: Boolean(row.auto_invoice),
        pendingPlanId: row.pending_plan_id === null || row.pending_plan_id === undefined ? null : Number(row.pending_plan_id),
        pendingBillingCycle: row.pending_billing_cycle ?? null,
        billingName: row.billing_name ?? null,
        billingPhone: row.billing_phone ?? null,
        billingEmail: row.billing_email ?? null,
        notes: row.notes ?? null,
        createdAt: iso(row.created_at)!,
        updatedAt: iso(row.updated_at)!,
    };
}

export function planFromRow(row: Record<string, any>): PlanPriceRow {
    return {
        id: Number(row.id),
        key: row.key,
        name: row.name,
        monthlyPrice: Number(row.monthly_price),
        yearlyPrice: Number(row.yearly_price),
        dbTier: row.db_tier,
        archivedAt: iso(row.archived_at),
    };
}

/** Per-cycle list price of a plan. */
export function planPrice(plan: PlanPriceRow, cycle: BillingCycle): number {
    return cycle === "yearly" ? plan.yearlyPrice : plan.monthlyPrice;
}

/** What the current period costs: the custom price, else the plan's list price for the cycle. */
export function effectivePrice(sub: SubscriptionRow, plan: PlanPriceRow): number {
    return sub.priceOverride ?? planPrice(plan, sub.billingCycle);
}

/** Monthly-normalized recurring revenue of one subscription (0 unless active / past due). */
export function mrrContribution(sub: SubscriptionRow, plan: PlanPriceRow): number {
    if (sub.status !== "active" && sub.status !== "past_due") return 0;
    const price = effectivePrice(sub, plan);
    return sub.billingCycle === "yearly" ? Math.round(price / 12) : price;
}

export interface CreateSubscriptionInput {
    tenantId: number;
    planId: number;
    billingCycle?: BillingCycle;
    trialDays?: number;
    priceOverride?: number | null;
    billingEmail?: string | null;
    billingName?: string | null;
    billingPhone?: string | null;
    autoInvoice?: boolean;
    actorId?: number | null;
    note?: string | null;
}

export interface UpdateSubscriptionInput {
    plan_id?: number;
    billing_cycle?: BillingCycle;
    effective?: "now" | "next_period";
    price_override?: number | null;
    auto_invoice?: boolean;
    billing_name?: string | null;
    billing_email?: string | null;
    billing_phone?: string | null;
    notes?: string | null;
}

/** Contact + flag columns written verbatim when they change (no subscription event, audit only). */
const PLAIN_FIELDS = ["auto_invoice", "billing_name", "billing_email", "billing_phone", "notes"] as const;
const PLAIN_COLUMN: Record<(typeof PLAIN_FIELDS)[number], keyof SubscriptionRow> = {
    auto_invoice: "autoInvoice",
    billing_name: "billingName",
    billing_email: "billingEmail",
    billing_phone: "billingPhone",
    notes: "notes",
};

/**
 * Bill a freshly (re)started paid period inside the caller's transaction: the plan invoice for
 * `[current_period_start, +cycle)`, due after the usual payment terms. Skipped when auto-invoicing
 * is off (backfilled / repaired rows) or the price is 0. Imported lazily — `InvoiceService` depends
 * on this module.
 */
async function billPeriodStart(trx: TransactionClientContract, sub: SubscriptionRow, actorId: number | null, today: string) {
    if (!sub.autoInvoice) return;
    const settings = await BillingSettingsService.get(trx);
    const { InvoiceService } = await import("#services/platform/invoice_service");
    await new InvoiceService(today).issueSubscriptionInvoice(trx, sub, sub.currentPeriodStart, {
        dueAt: addDays(today, settings.invoiceDueDays),
        actorId,
    });
}

/**
 * The single writer of `subscriptions` (spec §4.3). Keeps the invariant `subscriptions.plan_id =
 * tenants.plan_id` by writing both in one `postgres_admin` transaction, appends a
 * `subscription_events` row per meaningful change, and audits every operator mutation. A PATCH that
 * changes nothing is a no-op (no event, no audit) so settle-then-persist toggles never pollute the
 * history. Status moves between trialing / active / past_due belong to `BillingStateService`; this
 * service only creates, edits, cancels, reactivates and extends trials.
 */
export class SubscriptionService {
    constructor(private readonly todayOverride?: string) {}

    today(settings: BillingSettings): string {
        return billingToday(settings.timezone, this.todayOverride);
    }

    async plan(client: Client, id: number): Promise<PlanPriceRow> {
        const row = await client.from("plans").where("id", id).first();
        if (!row) throw new PlatformError(422, "E_PLAN_NOT_FOUND", "Plan not found", { field: "plan_id" });
        return planFromRow(row);
    }

    async find(client: Client, tenantId: number, lock = false): Promise<SubscriptionRow | null> {
        const query = client.from("subscriptions").where("tenant_id", tenantId);
        if (lock && "isTransaction" in client && client.isTransaction) query.forUpdate();
        const row = await query.first();
        return row ? subscriptionFromRow(row) : null;
    }

    async recordEvent(
        client: Client,
        sub: { id: number; tenantId: number },
        kind: SubscriptionEventKind,
        opts: { from?: object | null; to?: object | null; actorId?: number | null; note?: string | null } = {},
    ): Promise<void> {
        await client.table("subscription_events").insert({
            subscription_id: sub.id,
            tenant_id: sub.tenantId,
            kind,
            from: opts.from ? JSON.stringify(opts.from) : null,
            to: opts.to ? JSON.stringify(opts.to) : null,
            actor_platform_user_id: opts.actorId ?? null,
            note: opts.note ?? null,
        });
    }

    /**
     * Create the shop's subscription inside the caller's transaction (provisioning, lazy repair). A
     * trial makes the first period `[today, today + trial_days)`; the first paid period then starts at
     * `trial_ends_at`. Without a trial the first period is one cycle from today.
     */
    async create(trx: TransactionClientContract, input: CreateSubscriptionInput): Promise<SubscriptionRow> {
        const settings = await BillingSettingsService.get(trx);
        const today = this.today(settings);
        const cycle = input.billingCycle ?? "monthly";
        const trialDays = input.trialDays ?? 0;
        const trialEndsAt = trialDays > 0 ? addDays(today, trialDays) : null;
        const rows = await trx
            .table("subscriptions")
            .insert({
                tenant_id: input.tenantId,
                plan_id: input.planId,
                status: trialEndsAt ? "trialing" : "active",
                billing_cycle: cycle,
                price_override: input.priceOverride ?? null,
                trial_ends_at: trialEndsAt,
                current_period_start: today,
                current_period_end: trialEndsAt ?? addCycle(today, cycle),
                auto_invoice: input.autoInvoice ?? true,
                billing_email: input.billingEmail ?? null,
                billing_name: input.billingName ?? null,
                billing_phone: input.billingPhone ?? null,
            })
            .returning("*");
        const sub = subscriptionFromRow(rows[0]);
        await this.recordEvent(trx, sub, "created", {
            to: {
                plan_id: sub.planId,
                status: sub.status,
                billing_cycle: sub.billingCycle,
                trial_ends_at: sub.trialEndsAt,
                price_override: sub.priceOverride,
                auto_invoice: sub.autoInvoice,
            },
            actorId: input.actorId ?? null,
            note: input.note ?? null,
        });
        if (!trialEndsAt) await billPeriodStart(trx, sub, input.actorId ?? null, today);
        return sub;
    }

    /**
     * Load the shop's subscription, creating a reviewed-later one (auto-invoicing off, like the
     * backfill) when a live shop somehow has none — e.g. a shop created by raw SQL. 404 for a
     * missing / deleted shop.
     */
    async ensure(trx: TransactionClientContract, tenantId: number, lock = false): Promise<SubscriptionRow> {
        const existing = await this.find(trx, tenantId, lock);
        if (existing) return existing;
        const tenant = await trx.from("tenants").where("id", tenantId).whereNull("deleted_at").first();
        if (!tenant) throw new PlatformError(404, "E_TENANT_NOT_FOUND", "Tenant not found");
        const owner = await trx
            .from("users")
            .where("tenant_id", tenantId)
            .where("role", "admin")
            .whereNull("deleted_at")
            .whereNotNull("email")
            .orderBy("id", "asc")
            .first();
        const created = await this.create(trx, {
            tenantId,
            planId: Number(tenant.plan_id),
            autoInvoice: false,
            billingEmail: owner?.email ?? null,
            note: "auto",
        });
        if (tenant.status === "archived") {
            await trx
                .from("subscriptions")
                .where("id", created.id)
                .update({ status: "canceled", canceled_at: DateTime.utc().toSQL() });
        }
        return (await this.find(trx, tenantId, lock))!;
    }

    async update(ctx: HttpContext, tenantId: number, input: UpdateSubscriptionInput): Promise<{ hint: string | null }> {
        const actorId = ctx.platformUser ? Number(ctx.platformUser.id) : null;
        let planChanged = false;
        const result = await admin().transaction(async (trx) => {
            const sub = await this.ensure(trx, tenantId, true);
            const currentPlan = await this.plan(trx, sub.planId);
            const patch: Record<string, unknown> = {};
            let hint: string | null = null;

            if (input.plan_id !== undefined || input.billing_cycle !== undefined) {
                const targetPlan = input.plan_id !== undefined ? await this.plan(trx, input.plan_id) : currentPlan;
                if (targetPlan.archivedAt && targetPlan.id !== sub.planId) {
                    throw new PlatformError(422, "E_PLAN_ARCHIVED", "This plan is archived", { field: "plan_id" });
                }
                const targetCycle = input.billing_cycle ?? sub.billingCycle;
                if ((input.effective ?? "next_period") === "now") {
                    if (targetPlan.id !== sub.planId) {
                        patch.plan_id = targetPlan.id;
                        planChanged = true;
                        await this.recordEvent(trx, sub, "plan_changed", {
                            from: { plan_id: sub.planId, plan_key: currentPlan.key },
                            to: { plan_id: targetPlan.id, plan_key: targetPlan.key },
                            actorId,
                        });
                        await trx
                            .from("tenants")
                            .where("id", tenantId)
                            .update({ plan_id: targetPlan.id, db_tier: targetPlan.dbTier, updated_at: DateTime.utc().toSQL() });
                    }
                    if (targetCycle !== sub.billingCycle) {
                        patch.billing_cycle = targetCycle;
                        await this.recordEvent(trx, sub, "cycle_changed", {
                            from: { billing_cycle: sub.billingCycle },
                            to: { billing_cycle: targetCycle },
                            actorId,
                        });
                    }
                    if (patch.plan_id !== undefined || patch.billing_cycle !== undefined) {
                        if (sub.pendingPlanId !== null || sub.pendingBillingCycle !== null) {
                            patch.pending_plan_id = null;
                            patch.pending_billing_cycle = null;
                        }
                        const before = effectivePrice(sub, currentPlan);
                        const after = sub.priceOverride ?? planPrice(targetPlan, targetCycle);
                        if (after > before) hint = "consider_manual_invoice";
                    }
                } else {
                    const pendingPlan = targetPlan.id !== sub.planId ? targetPlan.id : null;
                    const pendingCycle = targetCycle !== sub.billingCycle ? targetCycle : null;
                    if (pendingPlan !== sub.pendingPlanId || pendingCycle !== sub.pendingBillingCycle) {
                        patch.pending_plan_id = pendingPlan;
                        patch.pending_billing_cycle = pendingCycle;
                        await this.recordEvent(trx, sub, "plan_change_scheduled", {
                            from: { pending_plan_id: sub.pendingPlanId, pending_billing_cycle: sub.pendingBillingCycle },
                            to: { pending_plan_id: pendingPlan, pending_billing_cycle: pendingCycle },
                            actorId,
                        });
                    }
                }
            }

            if (input.price_override !== undefined && input.price_override !== sub.priceOverride) {
                patch.price_override = input.price_override;
                await this.recordEvent(trx, sub, "price_changed", {
                    from: { price_override: sub.priceOverride },
                    to: { price_override: input.price_override },
                    actorId,
                });
            }
            for (const field of PLAIN_FIELDS) {
                const next = input[field];
                if (next !== undefined && next !== sub[PLAIN_COLUMN[field]]) patch[field] = next;
            }

            if (Object.keys(patch).length === 0) return { hint: null };
            await trx
                .from("subscriptions")
                .where("id", sub.id)
                .update({ ...patch, updated_at: DateTime.utc().toSQL() });
            await PlatformAudit.record(
                ctx,
                { action: "subscription.update", entityKind: "subscription", entityId: sub.id, tenantId, payload: input },
                trx,
            );
            return { hint };
        });
        if (planChanged) await invalidateTenantResolution();
        return result;
    }

    async cancel(ctx: HttpContext, tenantId: number, input: { at_period_end: boolean; reason: string }): Promise<void> {
        const actorId = ctx.platformUser ? Number(ctx.platformUser.id) : null;
        await admin().transaction(async (trx) => {
            const sub = await this.ensure(trx, tenantId, true);
            if (sub.status === "canceled") {
                throw new PlatformError(409, "E_ALREADY_CANCELED", "This subscription is already canceled");
            }
            if (input.at_period_end) {
                await trx
                    .from("subscriptions")
                    .where("id", sub.id)
                    .update({ cancel_at_period_end: true, updated_at: DateTime.utc().toSQL() });
            } else {
                await trx.from("subscriptions").where("id", sub.id).update({
                    status: "canceled",
                    canceled_at: DateTime.utc().toSQL(),
                    cancel_at_period_end: false,
                    pending_plan_id: null,
                    pending_billing_cycle: null,
                    updated_at: DateTime.utc().toSQL(),
                });
            }
            await this.recordEvent(trx, sub, "canceled", {
                from: { status: sub.status },
                to: input.at_period_end ? { at_period_end: true, ends_on: sub.currentPeriodEnd } : { status: "canceled" },
                actorId,
                note: input.reason,
            });
            await PlatformAudit.record(
                ctx,
                { action: "subscription.cancel", entityKind: "subscription", entityId: sub.id, tenantId, payload: input },
                trx,
            );
        });
    }

    /**
     * Archive's side of the subscription: cancel immediately and stop auto-invoicing, inside the
     * lifecycle transaction. No-op for an already-canceled row (still turns auto-invoicing off).
     */
    async cancelForArchive(trx: TransactionClientContract, tenantId: number, reason: string, actorId: number | null) {
        const sub = await this.ensure(trx, tenantId, true);
        const now = DateTime.utc().toSQL();
        if (sub.status === "canceled") {
            if (sub.autoInvoice)
                await trx.from("subscriptions").where("id", sub.id).update({ auto_invoice: false, updated_at: now });
            return;
        }
        await trx.from("subscriptions").where("id", sub.id).update({
            status: "canceled",
            canceled_at: now,
            cancel_at_period_end: false,
            auto_invoice: false,
            pending_plan_id: null,
            pending_billing_cycle: null,
            updated_at: now,
        });
        await this.recordEvent(trx, sub, "canceled", {
            from: { status: sub.status },
            to: { status: "canceled", auto_invoice: false },
            actorId,
            note: reason,
        });
    }

    /**
     * Canceled → active with a fresh period starting today (and its invoice, when the price is > 0 —
     * see the period-start hook). A pending "cancel at period end" is simply withdrawn.
     */
    async reactivate(ctx: HttpContext, tenantId: number, input: { billing_cycle?: BillingCycle }): Promise<void> {
        const actorId = ctx.platformUser ? Number(ctx.platformUser.id) : null;
        await admin().transaction(async (trx) => {
            const sub = await this.ensure(trx, tenantId, true);
            if (sub.status !== "canceled") {
                if (!sub.cancelAtPeriodEnd) {
                    throw new PlatformError(409, "E_NOT_CANCELED", "Only a canceled subscription can be reactivated");
                }
                await trx
                    .from("subscriptions")
                    .where("id", sub.id)
                    .update({ cancel_at_period_end: false, updated_at: DateTime.utc().toSQL() });
                await this.recordEvent(trx, sub, "reactivated", {
                    from: { at_period_end: true },
                    to: { at_period_end: false },
                    actorId,
                });
            } else {
                const tenant = await trx.from("tenants").where("id", tenantId).first();
                if (tenant?.status === "archived") {
                    throw new PlatformError(
                        409,
                        "E_INVALID_TRANSITION",
                        "Unarchive the shop before reactivating its subscription",
                        {
                            from: "archived",
                            to: "active",
                        },
                    );
                }
                const settings = await BillingSettingsService.get(trx);
                const today = this.today(settings);
                const cycle = input.billing_cycle ?? sub.billingCycle;
                const rows = await trx
                    .from("subscriptions")
                    .where("id", sub.id)
                    .update({
                        status: "active",
                        billing_cycle: cycle,
                        canceled_at: null,
                        cancel_at_period_end: false,
                        trial_ends_at: null,
                        current_period_start: today,
                        current_period_end: addCycle(today, cycle),
                        updated_at: DateTime.utc().toSQL(),
                    })
                    .returning("*");
                await this.recordEvent(trx, sub, "reactivated", {
                    from: { status: "canceled" },
                    to: { status: "active", billing_cycle: cycle, current_period_start: today },
                    actorId,
                });
                await billPeriodStart(trx, subscriptionFromRow(rows[0]), actorId, today);
            }
            await PlatformAudit.record(
                ctx,
                { action: "subscription.reactivate", entityKind: "subscription", entityId: sub.id, tenantId, payload: input },
                trx,
            );
        });
    }

    /**
     * Billing pauses while a shop is suspended (the renewal job skips it). On restore, a subscription
     * whose period ran out during the suspension restarts from the restore date — a fresh period
     * billed like a reactivation — instead of back-billing the paused time. A period that is still
     * running is left alone. Returns the new period start, or null when nothing changed.
     */
    async resumeAfterSuspension(
        trx: TransactionClientContract,
        tenantId: number,
        actorId: number | null,
    ): Promise<string | null> {
        const sub = await this.find(trx, tenantId, true);
        if (!sub || sub.status === "canceled") return null;
        const settings = await BillingSettingsService.get(trx);
        const today = this.today(settings);
        if (sub.currentPeriodEnd > today) return null;
        const cycle = sub.pendingBillingCycle ?? sub.billingCycle;
        const rows = await trx
            .from("subscriptions")
            .where("id", sub.id)
            .update({
                plan_id: sub.pendingPlanId ?? sub.planId,
                billing_cycle: cycle,
                pending_plan_id: null,
                pending_billing_cycle: null,
                status: sub.status === "trialing" ? "active" : sub.status,
                current_period_start: today,
                current_period_end: addCycle(today, cycle),
                updated_at: DateTime.utc().toSQL(),
            })
            .returning("*");
        if (sub.pendingPlanId !== null && sub.pendingPlanId !== sub.planId) {
            const plan = await this.plan(trx, sub.pendingPlanId);
            await trx.from("tenants").where("id", tenantId).update({ plan_id: plan.id, db_tier: plan.dbTier });
        }
        await this.recordEvent(trx, sub, "period_renewed", {
            from: { current_period_start: sub.currentPeriodStart, current_period_end: sub.currentPeriodEnd },
            to: { current_period_start: today, current_period_end: addCycle(today, cycle) },
            actorId,
            note: "resumed_after_suspension",
        });
        await billPeriodStart(trx, subscriptionFromRow(rows[0]), actorId, today);
        return today;
    }

    /** Push the trial end out (> today, ≤ today + 90). The trial period's end moves with it. */
    async extendTrial(ctx: HttpContext, tenantId: number, until: string): Promise<void> {
        const actorId = ctx.platformUser ? Number(ctx.platformUser.id) : null;
        await admin().transaction(async (trx) => {
            const sub = await this.ensure(trx, tenantId, true);
            if (sub.status !== "trialing") {
                throw new PlatformError(409, "E_NOT_TRIALING", "Only a trialing subscription can be extended");
            }
            const settings = await BillingSettingsService.get(trx);
            const today = this.today(settings);
            const span = daysBetween(today, until);
            if (Number.isNaN(span) || span < 1 || span > 90) {
                throw new PlatformError(422, "E_TRIAL_RANGE", "The trial can end tomorrow at the earliest and within 90 days", {
                    field: "until",
                });
            }
            await trx
                .from("subscriptions")
                .where("id", sub.id)
                .update({ trial_ends_at: until, current_period_end: until, updated_at: DateTime.utc().toSQL() });
            await this.recordEvent(trx, sub, "trial_extended", {
                from: { trial_ends_at: sub.trialEndsAt },
                to: { trial_ends_at: until },
                actorId,
            });
            await PlatformAudit.record(
                ctx,
                {
                    action: "subscription.extend_trial",
                    entityKind: "subscription",
                    entityId: sub.id,
                    tenantId,
                    payload: { until },
                },
                trx,
            );
        });
    }
}
