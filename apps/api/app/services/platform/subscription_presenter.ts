import db from "@adonisjs/lucid/services/db";
import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";

import { billingToday } from "#services/platform/billing_dates";
import { BillingSettingsService } from "#services/platform/billing_settings_service";
import {
    type PlanPriceRow,
    planFromRow,
    type SubscriptionRow,
    SubscriptionService,
    subscriptionFromRow,
} from "#services/platform/subscription_service";
import {
    type SubscriptionEventRow,
    toSubscriptionCore,
    toSubscriptionEvent,
} from "#transformers/platform/subscription_transformer";

type Client = QueryClientContract | TransactionClientContract;

function admin() {
    return db.connection("postgres_admin");
}

async function plansById(client: Client, ids: number[]): Promise<Map<number, PlanPriceRow>> {
    const unique = [...new Set(ids)];
    const map = new Map<number, PlanPriceRow>();
    if (unique.length === 0) return map;
    const rows = await client.from("plans").whereIn("id", unique);
    for (const row of rows) map.set(Number(row.id), planFromRow(row));
    return map;
}

/** Subscription ids whose upcoming period (`current_period_end`) already has an invoice. */
async function upcomingInvoiced(client: Client, subs: SubscriptionRow[]): Promise<Set<number>> {
    const out = new Set<number>();
    if (subs.length === 0) return out;
    const hasInvoices = await client.rawQuery(`SELECT to_regclass('public.invoices') IS NOT NULL AS ok`);
    if (!hasInvoices.rows[0]?.ok) return out;
    const keys = subs.map((s) => `sub:${s.id}:${s.currentPeriodEnd}`);
    const rows = await client.from("invoices").whereIn("idempotency_key", keys).select("subscription_id");
    for (const row of rows) out.add(Number(row.subscription_id));
    return out;
}

/**
 * Builds `PlatformSubscription` / `PlatformSubscriptionListItem` wire shapes. Batch-friendly: one
 * query per related table regardless of row count.
 */
export const SubscriptionPresenter = {
    /** Detail for one shop, with its latest 20 events. Lazily repairs a missing row (see `ensure`). */
    async detail(tenantId: number) {
        const sub = await admin().transaction((trx) => new SubscriptionService().ensure(trx, tenantId));
        const client = admin();
        const settings = await BillingSettingsService.get(client);
        const plans = await plansById(client, [sub.planId, ...(sub.pendingPlanId ? [sub.pendingPlanId] : [])]);
        const invoiced = await upcomingInvoiced(client, [sub]);
        const events = (await client
            .from("subscription_events as e")
            .leftJoin("platform_users as u", "u.id", "e.actor_platform_user_id")
            .where("e.subscription_id", sub.id)
            .orderBy("e.occurred_at", "desc")
            .orderBy("e.id", "desc")
            .limit(20)
            .select("e.*", "u.id as actor_id", "u.name as actor_name")) as SubscriptionEventRow[];
        return {
            ...toSubscriptionCore(sub, {
                plan: plans.get(sub.planId)!,
                pendingPlan: sub.pendingPlanId ? (plans.get(sub.pendingPlanId) ?? null) : null,
                today: billingToday(settings.timezone),
                renewalLeadDays: settings.renewalLeadDays,
                nextPeriodInvoiced: invoiced.has(sub.id),
            }),
            events: events.map(toSubscriptionEvent),
        };
    },

    /** List rows (with a tenant summary) in the order of `ids`. */
    async list(ids: number[]) {
        if (ids.length === 0) return [];
        const client = admin();
        const settings = await BillingSettingsService.get(client);
        const today = billingToday(settings.timezone);
        const rows = await client
            .from("subscriptions as s")
            .join("tenants as t", "t.id", "s.tenant_id")
            .whereIn("s.id", ids)
            .select("s.*", "t.name as tenant_name", "t.slug as tenant_slug", "t.status as tenant_status");
        const subs = rows.map((r: Record<string, any>) => ({ row: r, sub: subscriptionFromRow(r) }));
        const plans = await plansById(
            client,
            subs.flatMap(({ sub }) => [sub.planId, ...(sub.pendingPlanId ? [sub.pendingPlanId] : [])]),
        );
        const invoiced = await upcomingInvoiced(
            client,
            subs.map(({ sub }) => sub),
        );
        const byId = new Map(subs.map((entry) => [entry.sub.id, entry]));
        return ids
            .map((id) => byId.get(id))
            .filter((entry): entry is (typeof subs)[number] => Boolean(entry))
            .map(({ row, sub }) => ({
                ...toSubscriptionCore(sub, {
                    plan: plans.get(sub.planId)!,
                    pendingPlan: sub.pendingPlanId ? (plans.get(sub.pendingPlanId) ?? null) : null,
                    today,
                    renewalLeadDays: settings.renewalLeadDays,
                    nextPeriodInvoiced: invoiced.has(sub.id),
                }),
                tenant: { id: sub.tenantId, name: row.tenant_name, slug: row.tenant_slug, status: row.tenant_status },
            }));
    },
};
