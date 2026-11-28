import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { addDays, billingToday, daysBetween, toIsoDate } from "#services/platform/billing_dates";
import { BillingNotifier } from "#services/platform/billing_notifier";
import { BillingSettingsService } from "#services/platform/billing_settings_service";
import { BillingStateService } from "#services/platform/billing_state_service";

function admin() {
    return db.connection("postgres_admin");
}

export interface DunningSummary {
    today: string;
    reconciled: number;
    flagged: number;
    cleared: number;
    reminders: { queued: number; skipped: number; failed: number };
}

/**
 * Daily dunning (spec §3.2 + §3.3). For every shop with an open invoice or a stale billing marker:
 * reconcile the derived state (balance, overdue-since, active ↔ past_due, clearing a flag that no
 * longer applies), stamp `invoices.flagged_at` on invoices past `suspension_threshold_days`, and flag
 * the shop "due for suspension" (`tenants.billing_flagged_at` + a `flagged_for_suspension` lifecycle
 * event, actor = system). It **never suspends** — that stays a manual click.
 *
 * Then the reminder cadence: every open, issued invoice whose `due_at + offset == today` for an offset
 * in `reminder_offsets` gets one reminder (idempotent per invoice + offset, see `BillingNotifier`).
 */
export class BillingDunningService {
    constructor(private readonly opts: { notifier?: BillingNotifier } = {}) {}

    async run(todayOverride?: string): Promise<DunningSummary> {
        const settings = await BillingSettingsService.get();
        const today = billingToday(settings.timezone, todayOverride);
        const summary: DunningSummary = {
            today,
            reconciled: 0,
            flagged: 0,
            cleared: 0,
            reminders: { queued: 0, skipped: 0, failed: 0 },
        };

        const tenantIds = (
            await admin().rawQuery(
                `SELECT DISTINCT tenant_id AS id FROM invoices WHERE status = 'open'
                 UNION
                 SELECT id FROM tenants WHERE deleted_at IS NULL AND (billing_flagged_at IS NOT NULL OR billing_overdue_since IS NOT NULL)`,
            )
        ).rows.map((r: { id: string | number }) => Number(r.id));

        const thresholdDate = addDays(today, -settings.suspensionThresholdDays);
        for (const tenantId of tenantIds) {
            await admin().transaction(async (trx) => {
                const before = await trx.from("tenants").where("id", tenantId).select("billing_flagged_at").first();
                await BillingStateService.reconcile(trx, tenantId, { today, settings });
                summary.reconciled += 1;
                const after = await trx.from("tenants").where("id", tenantId).select("billing_flagged_at").first();
                if (before?.billing_flagged_at && !after?.billing_flagged_at) summary.cleared += 1;

                const due = await trx
                    .from("invoices")
                    .where("tenant_id", tenantId)
                    .where("status", "open")
                    .where("due_at", "<=", thresholdDate)
                    .orderBy("due_at", "asc")
                    .forUpdate();
                if (due.length === 0) return;
                const now = DateTime.utc().toSQL();
                await trx
                    .from("invoices")
                    .whereIn(
                        "id",
                        due.filter((i) => !i.flagged_at).map((i) => i.id),
                    )
                    .update({ flagged_at: now });
                if (!after?.billing_flagged_at) {
                    const oldest = due[0];
                    await trx.from("tenants").where("id", tenantId).update({ billing_flagged_at: now });
                    await trx.table("tenant_lifecycle_events").insert({
                        tenant_id: tenantId,
                        kind: "flagged_for_suspension",
                        metadata: JSON.stringify({
                            invoice_id: Number(oldest.id),
                            invoice_number: oldest.number,
                            days_overdue: daysBetween(toIsoDate(oldest.due_at)!, today),
                        }),
                    });
                    summary.flagged += 1;
                }
            });
        }

        const offsets = settings.reminderOffsets;
        if (offsets.length > 0) {
            const byDue = new Map(offsets.map((offset) => [addDays(today, -offset), offset]));
            const invoices = await admin()
                .from("invoices")
                .where("status", "open")
                .whereNotNull("issued_at")
                .whereIn("due_at", [...byDue.keys()])
                .select("id", "due_at");
            const notifier = this.opts.notifier ?? new BillingNotifier();
            for (const invoice of invoices) {
                const offset = byDue.get(toIsoDate(invoice.due_at)!);
                if (offset === undefined) continue;
                const result = await notifier.autoRemind(Number(invoice.id), offset);
                if (result !== "duplicate") summary.reminders[result] += 1;
            }
        }
        return summary;
    }
}
