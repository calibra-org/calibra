import db from "@adonisjs/lucid/services/db";

import { addDays, billingToday, daysBetween, toIsoDate } from "#services/platform/billing_dates";
import { BillingSettingsService } from "#services/platform/billing_settings_service";

function admin() {
    return db.connection("postgres_admin");
}

/** `AttentionShop` (spec §4.8). Optional fields appear only where they mean something. */
export interface AttentionShop {
    tenant: { id: number; name: string; slug: string; status: string };
    amount_due?: number;
    days_overdue?: number;
    trial_ends_at?: string;
    health_score?: number;
    detail?: string | null;
}

function tenantRef(row: Record<string, any>) {
    return { id: Number(row.id), name: row.name, slug: row.slug, status: row.status };
}

/**
 * Fleet billing rollups for the console home: the overview `billing` KPI block and the billing /
 * maintenance sections of `GET /overview/attention`. Live SQL on the admin connection; money is Rial
 * minor units. MRR = Σ effective price of active + past-due subscriptions (yearly ÷ 12); trialing
 * subscriptions are excluded (and counted separately).
 */
export const BillingOverviewService = {
    async kpis() {
        const settings = await BillingSettingsService.get();
        const today = billingToday(settings.timezone);
        const mrrRow = await admin()
            .rawQuery(
                `SELECT
                    COALESCE(SUM(CASE WHEN s.billing_cycle = 'yearly'
                        THEN ROUND(COALESCE(s.price_override, p.yearly_price) / 12.0)
                        ELSE COALESCE(s.price_override, p.monthly_price) END)
                        FILTER (WHERE s.status IN ('active', 'past_due')), 0)::bigint AS mrr,
                    COUNT(*) FILTER (WHERE s.status = 'trialing')::int AS trialing
                 FROM subscriptions s
                 JOIN plans p ON p.id = s.plan_id
                 JOIN tenants t ON t.id = s.tenant_id AND t.deleted_at IS NULL`,
            )
            .then((r) => r.rows[0]);
        const inv = await admin()
            .rawQuery(
                `SELECT COALESCE(SUM(amount_due) FILTER (WHERE status = 'open'), 0)::bigint AS open_total,
                        COALESCE(SUM(amount_due) FILTER (WHERE status = 'open' AND due_at < :today), 0)::bigint AS overdue_total,
                        COUNT(*) FILTER (WHERE status = 'open' AND due_at < :today)::int AS overdue_count
                 FROM invoices`,
                { today },
            )
            .then((r) => r.rows[0]);
        const collected = await admin()
            .rawQuery(
                `SELECT COALESCE(SUM(amount), 0)::bigint AS n FROM payments WHERE status = 'recorded' AND paid_on >= :from`,
                {
                    from: addDays(today, -30),
                },
            )
            .then((r) => r.rows[0]);
        const flagged = await admin()
            .rawQuery(`SELECT COUNT(*)::int AS n FROM tenants WHERE deleted_at IS NULL AND billing_flagged_at IS NOT NULL`)
            .then((r) => r.rows[0]);
        const mrr = Number(mrrRow?.mrr ?? 0);
        return {
            mrr,
            arr: mrr * 12,
            open_total: Number(inv?.open_total ?? 0),
            overdue_total: Number(inv?.overdue_total ?? 0),
            overdue_count: Number(inv?.overdue_count ?? 0),
            collected_30d: Number(collected?.n ?? 0),
            flagged_count: Number(flagged?.n ?? 0),
            trialing_count: Number(mrrRow?.trialing ?? 0),
        };
    },

    /**
     * Attention lists. `certs` and `going_quiet` stay empty until the domain probe (M6) and health
     * score (M7) land — the shape is final so the console doesn't change then.
     */
    async attention() {
        const settings = await BillingSettingsService.get();
        const today = billingToday(settings.timezone);

        const owed = await admin()
            .from("tenants as t")
            .whereNull("t.deleted_at")
            .whereNotNull("t.billing_overdue_since")
            .select(
                "t.id",
                "t.name",
                "t.slug",
                "t.status",
                "t.billing_balance_due",
                "t.billing_overdue_since",
                "t.billing_flagged_at",
            )
            .orderBy("t.billing_overdue_since", "asc");
        const toShop = (row: Record<string, any>): AttentionShop => ({
            tenant: tenantRef(row),
            amount_due: Number(row.billing_balance_due),
            days_overdue: daysBetween(toIsoDate(row.billing_overdue_since)!, today),
        });
        const flaggedRows = await admin()
            .from("tenants as t")
            .whereNull("t.deleted_at")
            .whereNotNull("t.billing_flagged_at")
            .select("t.id", "t.name", "t.slug", "t.status", "t.billing_balance_due", "t.billing_overdue_since")
            .orderBy("t.billing_overdue_since", "asc");
        const flagged = flaggedRows.map((row) => ({
            ...toShop({ ...row, billing_overdue_since: row.billing_overdue_since ?? today }),
        }));
        const flaggedIds = new Set(flagged.map((f) => f.tenant.id));
        const overdue = owed
            .filter((row) => !flaggedIds.has(Number(row.id)))
            .slice(0, 10)
            .map(toShop);

        const trials = await admin()
            .from("subscriptions as s")
            .join("tenants as t", "t.id", "s.tenant_id")
            .whereNull("t.deleted_at")
            .where("s.status", "trialing")
            .where("s.trial_ends_at", "<=", addDays(today, 7))
            .select("t.id", "t.name", "t.slug", "t.status", "s.trial_ends_at")
            .orderBy("s.trial_ends_at", "asc");
        const maintenance = await admin()
            .from("tenants as t")
            .whereNull("t.deleted_at")
            .where("t.maintenance_mode", true)
            .select("t.id", "t.name", "t.slug", "t.status", "t.maintenance_message")
            .orderBy("t.name", "asc");

        return {
            flagged,
            overdue,
            certs: [] as Array<Record<string, unknown>>,
            trials_ending: trials.map((row) => ({ tenant: tenantRef(row), trial_ends_at: toIsoDate(row.trial_ends_at)! })),
            going_quiet: [] as AttentionShop[],
            maintenance: maintenance.map((row) => ({ tenant: tenantRef(row), detail: row.maintenance_message ?? null })),
        };
    },
};
