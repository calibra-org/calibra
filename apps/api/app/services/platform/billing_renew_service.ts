import db from "@adonisjs/lucid/services/db";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { addCycle, addDays, billingToday } from "#services/platform/billing_dates";
import { BillingNotifier } from "#services/platform/billing_notifier";
import { BillingSettingsService } from "#services/platform/billing_settings_service";
import { BillingStateService } from "#services/platform/billing_state_service";
import { InvoiceService } from "#services/platform/invoice_service";
import { SubscriptionService, subscriptionFromRow, type SubscriptionRow } from "#services/platform/subscription_service";

function admin() {
    return db.connection("postgres_admin");
}

export interface RenewSummary {
    today: string;
    scanned: number;
    renewed: number;
    issued: number;
    canceled: number;
    converted: number;
}

/**
 * Daily renewal (spec §3.1). For every non-canceled, auto-invoicing subscription of an **active**
 * shop (suspended and archived shops are paused — founder decision: no invoices while suspended):
 *
 * 1. Roll elapsed periods: apply a scheduled plan / cycle change, honour cancel-at-period-end, end a
 *    trial (→ active when its first invoice is paid or the plan is free), and advance
 *    `[start, end)` by one cycle (`period_renewed`).
 * 2. Issue the upcoming period's invoice once `today ≥ current_period_end − renewal_lead_days`
 *    (idempotent on `sub:{id}:{period_start}`, due on the period start, priced from the plan that
 *    will apply then). Free periods issue nothing.
 *
 * Each subscription runs in its own transaction with the row locked, so a crash mid-run leaves every
 * other shop consistent and a re-run is a no-op. `today` is injectable (tests, `billing:run --date`).
 */
export class BillingRenewService {
    constructor(private readonly opts: { notifier?: BillingNotifier } = {}) {}

    async run(todayOverride?: string): Promise<RenewSummary> {
        const settings = await BillingSettingsService.get();
        const today = billingToday(settings.timezone, todayOverride);
        const rows = await admin()
            .from("subscriptions as s")
            .join("tenants as t", "t.id", "s.tenant_id")
            .whereNot("s.status", "canceled")
            .where("s.auto_invoice", true)
            .where("t.status", "active")
            .whereNull("t.deleted_at")
            .select("s.tenant_id")
            .orderBy("s.id", "asc");
        const summary: RenewSummary = { today, scanned: rows.length, renewed: 0, issued: 0, canceled: 0, converted: 0 };
        const issued: number[] = [];
        for (const row of rows) {
            const result = await admin().transaction((trx) =>
                this.renewOne(trx, Number(row.tenant_id), today, settings.renewalLeadDays),
            );
            summary.renewed += result.renewed;
            summary.canceled += result.canceled ? 1 : 0;
            summary.converted += result.converted ? 1 : 0;
            if (result.invoiceId) {
                summary.issued += 1;
                issued.push(result.invoiceId);
            }
        }
        const notifier = this.opts.notifier ?? new BillingNotifier();
        for (const id of issued) await notifier.invoiceIssued(id);
        return summary;
    }

    private async renewOne(trx: TransactionClientContract, tenantId: number, today: string, leadDays: number) {
        const subs = new SubscriptionService(today);
        let sub = (await subs.find(trx, tenantId, true)) as SubscriptionRow;
        const out = { renewed: 0, canceled: false, converted: false, invoiceId: null as number | null };
        if (!sub || sub.status === "canceled" || !sub.autoInvoice) return out;

        while (sub.currentPeriodEnd <= today) {
            if (sub.cancelAtPeriodEnd) {
                await trx.from("subscriptions").where("id", sub.id).update({
                    status: "canceled",
                    canceled_at: DateTime.utc().toSQL(),
                    cancel_at_period_end: false,
                    updated_at: DateTime.utc().toSQL(),
                });
                await subs.recordEvent(trx, sub, "canceled", {
                    from: { status: sub.status },
                    to: { status: "canceled" },
                    note: "period_end",
                });
                out.canceled = true;
                return out;
            }
            const patch: Record<string, unknown> = {};
            if (sub.pendingPlanId !== null && sub.pendingPlanId !== sub.planId) {
                const plan = await subs.plan(trx, sub.pendingPlanId);
                patch.plan_id = plan.id;
                await trx
                    .from("tenants")
                    .where("id", tenantId)
                    .update({ plan_id: plan.id, db_tier: plan.dbTier, updated_at: DateTime.utc().toSQL() });
                await subs.recordEvent(trx, sub, "plan_changed", {
                    from: { plan_id: sub.planId },
                    to: { plan_id: plan.id },
                    note: "scheduled",
                });
            }
            const cycle = sub.pendingBillingCycle ?? sub.billingCycle;
            if (cycle !== sub.billingCycle) {
                patch.billing_cycle = cycle;
                await subs.recordEvent(trx, sub, "cycle_changed", {
                    from: { billing_cycle: sub.billingCycle },
                    to: { billing_cycle: cycle },
                    note: "scheduled",
                });
            }
            if (sub.status === "trialing") {
                const firstInvoice = await trx
                    .from("invoices")
                    .where("idempotency_key", `sub:${sub.id}:${sub.currentPeriodEnd}`)
                    .first();
                if (!firstInvoice || firstInvoice.status === "paid") {
                    patch.status = "active";
                    out.converted = true;
                    await subs.recordEvent(trx, sub, "trial_converted", {
                        from: { status: "trialing" },
                        to: { status: "active" },
                    });
                }
            }
            const start = sub.currentPeriodEnd;
            const end = addCycle(start, cycle);
            await trx
                .from("subscriptions")
                .where("id", sub.id)
                .update({
                    ...patch,
                    pending_plan_id: null,
                    pending_billing_cycle: null,
                    current_period_start: start,
                    current_period_end: end,
                    updated_at: DateTime.utc().toSQL(),
                });
            await subs.recordEvent(trx, sub, "period_renewed", {
                from: { current_period_start: sub.currentPeriodStart, current_period_end: sub.currentPeriodEnd },
                to: { current_period_start: start, current_period_end: end },
            });
            out.renewed += 1;
            sub = subscriptionFromRow(await trx.from("subscriptions").where("id", sub.id).first());
        }

        if (!sub.cancelAtPeriodEnd && today >= addDays(sub.currentPeriodEnd, -leadDays)) {
            out.invoiceId = await new InvoiceService(today).issueSubscriptionInvoice(trx, sub, sub.currentPeriodEnd, {
                planId: sub.pendingPlanId ?? sub.planId,
                cycle: sub.pendingBillingCycle ?? sub.billingCycle,
                dueAt: sub.currentPeriodEnd,
            });
        }
        await BillingStateService.reconcile(trx, tenantId, { today });
        return out;
    }
}
