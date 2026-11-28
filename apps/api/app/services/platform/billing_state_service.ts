import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { billingToday, daysBetween, toIsoDate } from "#services/platform/billing_dates";
import { type BillingSettings, BillingSettingsService } from "#services/platform/billing_settings_service";

type Client = QueryClientContract | TransactionClientContract;

export type DerivedInvoiceState = "draft" | "open" | "in_grace" | "overdue" | "flagged" | "paid" | "void" | "uncollectible";

/**
 * Derived (never stored) invoice state: an open invoice past `due_at` is `in_grace` for up to
 * `grace_days`, then `overdue`, then `flagged` ("due for suspension") from
 * `suspension_threshold_days`. `days_overdue` is 0 unless the invoice is open and past due.
 */
export function deriveInvoiceState(
    invoice: { status: string; due_at: string | null },
    today: string,
    settings: Pick<BillingSettings, "graceDays" | "suspensionThresholdDays">,
): { state: DerivedInvoiceState; daysOverdue: number } {
    if (invoice.status !== "open") return { state: invoice.status as DerivedInvoiceState, daysOverdue: 0 };
    if (!invoice.due_at || invoice.due_at >= today) return { state: "open", daysOverdue: 0 };
    const days = daysBetween(invoice.due_at, today);
    if (days >= settings.suspensionThresholdDays) return { state: "flagged", daysOverdue: days };
    if (days > settings.graceDays) return { state: "overdue", daysOverdue: days };
    return { state: "in_grace", daysOverdue: days };
}

/**
 * The only writer of the derived billing state (spec §2.3): `tenants.billing_balance_due`,
 * `tenants.billing_overdue_since`, and the subscription's trialing / active ↔ past_due moves. Runs
 * after every invoice / payment mutation (inside its transaction) and from the daily dunning job.
 * Flagging for suspension is the dunning job's business; reconcile only *clears* a stale flag once no
 * invoice meets the threshold any more, so a payment immediately lifts the banner.
 */
export const BillingStateService = {
    async reconcile(client: Client, tenantId: number, opts: { today?: string; settings?: BillingSettings } = {}) {
        const settings = opts.settings ?? (await BillingSettingsService.get(client));
        const today = billingToday(settings.timezone, opts.today);

        const agg = await client
            .from("invoices")
            .where("tenant_id", tenantId)
            .where("status", "open")
            .select(
                client.raw("COALESCE(SUM(amount_due), 0)::bigint AS balance"),
                client.raw("MIN(due_at) FILTER (WHERE due_at < ?) AS overdue_since", [today]),
                client.raw("MIN(due_at) AS oldest_due"),
            )
            .first();
        const balance = Number(agg?.balance ?? 0);
        const overdueSince = toIsoDate(agg?.overdue_since);
        const tenant = await client.from("tenants").where("id", tenantId).select("billing_flagged_at").first();
        const patch: Record<string, unknown> = { billing_balance_due: balance, billing_overdue_since: overdueSince };
        const thresholdHit = overdueSince !== null && daysBetween(overdueSince, today) >= settings.suspensionThresholdDays;
        let flagCleared = false;
        if (tenant?.billing_flagged_at && !thresholdHit) {
            patch.billing_flagged_at = null;
            flagCleared = true;
        }
        await client.from("tenants").where("id", tenantId).update(patch);
        if (flagCleared) {
            await client.table("tenant_lifecycle_events").insert({
                tenant_id: tenantId,
                kind: "flag_cleared",
                metadata: JSON.stringify({ balance_due: balance }),
            });
        }

        const sub = await client.from("subscriptions").where("tenant_id", tenantId).first();
        if (!sub || sub.status === "canceled") return { balance, overdueSince };
        let next: string = sub.status;
        if (overdueSince !== null) next = "past_due";
        else if (sub.status === "past_due") {
            const trialEnds = toIsoDate(sub.trial_ends_at);
            next = trialEnds && trialEnds > today ? "trialing" : "active";
        }
        if (next !== sub.status) {
            await client.from("subscriptions").where("id", sub.id).update({ status: next, updated_at: DateTime.utc().toSQL() });
            await client.table("subscription_events").insert({
                subscription_id: sub.id,
                tenant_id: tenantId,
                kind: "status_changed",
                from: JSON.stringify({ status: sub.status }),
                to: JSON.stringify({ status: next }),
            });
        }
        return { balance, overdueSince };
    },
};
