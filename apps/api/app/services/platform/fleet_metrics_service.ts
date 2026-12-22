import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import { notSampleOrderSql, notSampleRecordSql } from "#services/samples/sample_kinds";

/**
 * Cross-tenant business metrics for the control plane. These run on the `postgres_admin`
 * (BYPASSRLS) connection and aggregate across every tenant — the platform deliberately reads the
 * whole fleet, so there is NO tenant RLS context here (RULE A). The revenue/orders definitions
 * mirror the admin analytics service (`status IN ('processing','completed','refunded')`, amounts in
 * minor units, soft-deleted rows excluded) so a shop's control-plane figures match its own admin
 * dashboards — the only change is an explicit `tenant_id` filter / `GROUP BY tenant_id`.
 */

/**
 * Inlined SQL literal for the counted-status set — identical to the admin analytics service. Inlined
 * (not bound) on purpose: Knex doesn't expand a named array binding inside `IN (...)`. The values are
 * compile-time constants, never user input.
 */
const COUNTED_SQL = "('processing','completed','refunded')";

/** Trailing-day count for the fleet-list revenue sparkline. */
const SPARK_DAYS = 14;

/** Billing/ops calendar zone — "this month" and day buckets on the console are Tehran days. */
const OPS_TZ = "Asia/Tehran";

export type SeriesUnit = "day" | "week" | "month";

export interface HeadlineKpis {
    /** Realized orders in the window. */
    orders: number;
    /** Gross revenue (sum of `grand_total`) in the tenant's currency minor units. */
    revenue: number;
    /** Total bytes stored in the tenant's media library. */
    storageBytes: number;
    /** Daily revenue for the trailing 14 days, oldest → newest, zero-filled to a fixed length. */
    spark: number[];
}

export interface RevenueByCurrency {
    currencyCode: string;
    amount: number;
}

export interface RevenueSeries {
    currencyCode: string;
    /** One point per Tehran day, oldest → newest, zero-filled to {@link SPARK_DAYS}. */
    points: Array<{ day: string; amount: number }>;
}

export interface FleetOverview {
    shops: { total: number; active: number; suspended: number; archived: number };
    /** GMV is reported per currency — the fleet spans currencies, so a single sum would be wrong. */
    revenue30d: RevenueByCurrency[];
    orders30d: number;
    customersTotal: number;
    storageBytes: number;
    /** Fleet GMV per currency for the trailing 14 days (server-side, not page-1 of the shop list). */
    revenueSeries: RevenueSeries[];
}

export interface TenantUsage {
    products: number;
    ordersTotal: number;
    /** Orders placed since the start of the current Tehran calendar month (matches `max_orders_per_month`). */
    ordersThisMonth: number;
    customersTotal: number;
    /** Live memberships with the `owner` role. */
    owners: number;
    /** Live memberships of any team role (owner, admin, staff). */
    members: number;
    storageBytes: number;
}

export interface TenantMetricsSeriesPoint {
    day: string;
    revenue: number;
    orders: number;
    newCustomers: number;
}

export interface TenantMetrics {
    range: { from: string; to: string; unit: SeriesUnit };
    currencyCode: string;
    kpis: {
        revenue: number;
        orders: number;
        customersNew: number;
        customersTotal: number;
        storageBytes: number;
    };
    series: TenantMetricsSeriesPoint[];
}

function admin() {
    return db.connection("postgres_admin");
}

export class FleetMetricsService {
    /** Fleet rollup for the console home: shop status counts, 30-day GMV (per currency), 30-day
     * order count, total customers, total stored bytes. */
    async overview(): Promise<FleetOverview> {
        const from = DateTime.utc().minus({ days: 30 }).toISO()!;

        const shopRows = (
            await admin().rawQuery(`SELECT status, COUNT(*)::bigint AS n FROM tenants WHERE deleted_at IS NULL GROUP BY status`)
        ).rows as Array<{ status: string; n: string }>;
        const shops = { total: 0, active: 0, suspended: 0, archived: 0 };
        for (const row of shopRows) {
            const n = Number(row.n);
            shops.total += n;
            if (row.status === "active") shops.active = n;
            else if (row.status === "suspended") shops.suspended = n;
            else if (row.status === "archived") shops.archived = n;
        }

        const revenueRows = (
            await admin().rawQuery(
                `SELECT currency, COALESCE(SUM(grand_total), 0)::bigint AS amount, COUNT(*)::bigint AS orders
                 FROM orders
                 WHERE deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} AND status IN ${COUNTED_SQL} AND created_at >= :from
                 GROUP BY currency
                 ORDER BY amount DESC`,
                { from },
            )
        ).rows as Array<{ currency: string; amount: string; orders: string }>;

        const revenue30d = revenueRows.map((r) => ({ currencyCode: r.currency, amount: Number(r.amount) }));
        const orders30d = revenueRows.reduce((sum, r) => sum + Number(r.orders), 0);

        const customersTotal = Number(
            (
                await admin().rawQuery(
                    `SELECT COUNT(*)::bigint AS n FROM customers WHERE deleted_at IS NULL AND ${notSampleRecordSql("customer", "customers")}`,
                )
            ).rows[0].n,
        );
        const storageBytes = Number(
            (
                await admin().rawQuery(
                    `SELECT COALESCE(SUM(size_bytes), 0)::bigint AS n FROM media WHERE ${notSampleRecordSql("media", "media")}`,
                )
            ).rows[0].n,
        );

        const revenueSeries = await this.revenueSeries();

        return { shops, revenue30d, orders30d, customersTotal, storageBytes, revenueSeries };
    }

    /**
     * Fleet GMV per currency per Tehran day over the trailing {@link SPARK_DAYS} days, zero-filled so
     * each currency has a dense series. One grouped query; currencies with no orders in the window
     * are omitted entirely.
     */
    async revenueSeries(): Promise<RevenueSeries[]> {
        const today = DateTime.now().setZone(OPS_TZ).startOf("day");
        const start = today.minus({ days: SPARK_DAYS - 1 });
        const rows = (
            await admin().rawQuery(
                `SELECT currency, (created_at AT TIME ZONE '${OPS_TZ}')::date AS day, COALESCE(SUM(grand_total), 0)::bigint AS amount
                 FROM orders
                 WHERE deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} AND status IN ${COUNTED_SQL} AND created_at >= :from
                 GROUP BY 1, 2`,
                { from: start.toUTC().toISO()! },
            )
        ).rows as Array<{ currency: string; day: string | Date; amount: string }>;

        const days = Array.from({ length: SPARK_DAYS }, (_, i) => start.plus({ days: i }).toISODate()!);
        const byCurrency = new Map<string, Map<string, number>>();
        for (const row of rows) {
            const day = typeof row.day === "string" ? row.day.slice(0, 10) : DateTime.fromJSDate(row.day).toISODate()!;
            const bucket = byCurrency.get(row.currency) ?? new Map<string, number>();
            bucket.set(day, Number(row.amount));
            byCurrency.set(row.currency, bucket);
        }
        return [...byCurrency.entries()]
            .map(([currencyCode, bucket]) => ({
                currencyCode,
                points: days.map((day) => ({ day, amount: bucket.get(day) ?? 0 })),
            }))
            .sort((a, b) => sumPoints(b.points) - sumPoints(a.points));
    }

    /**
     * Headline KPIs (orders + revenue over the last `sinceDays`, plus lifetime storage) for a set of
     * tenants — used to decorate the fleet list. Two grouped queries keyed by `tenant_id`, merged in
     * memory, so the list stays one round-trip per metric regardless of page size.
     */
    async headlineKpis(tenantIds: number[], sinceDays = 30): Promise<Map<number, HeadlineKpis>> {
        const out = new Map<number, HeadlineKpis>();
        if (tenantIds.length === 0) return out;
        for (const id of tenantIds)
            out.set(id, { orders: 0, revenue: 0, storageBytes: 0, spark: Array.from({ length: SPARK_DAYS }, () => 0) });

        const from = DateTime.utc().minus({ days: sinceDays }).toISO()!;
        const orderRows = (
            await admin().rawQuery(
                `SELECT tenant_id, COUNT(*)::bigint AS orders, COALESCE(SUM(grand_total), 0)::bigint AS revenue
                 FROM orders
                 WHERE deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} AND status IN ${COUNTED_SQL} AND created_at >= :from AND tenant_id = ANY(:ids)
                 GROUP BY tenant_id`,
                { from, ids: tenantIds },
            )
        ).rows as Array<{ tenant_id: string; orders: string; revenue: string }>;
        for (const row of orderRows) {
            const entry = out.get(Number(row.tenant_id));
            if (entry) {
                entry.orders = Number(row.orders);
                entry.revenue = Number(row.revenue);
            }
        }

        const storageRows = (
            await admin().rawQuery(
                `SELECT tenant_id, COALESCE(SUM(size_bytes), 0)::bigint AS bytes
                 FROM media WHERE tenant_id = ANY(:ids) AND ${notSampleRecordSql("media", "media")} GROUP BY tenant_id`,
                { ids: tenantIds },
            )
        ).rows as Array<{ tenant_id: string; bytes: string }>;
        for (const row of storageRows) {
            const entry = out.get(Number(row.tenant_id));
            if (entry) entry.storageBytes = Number(row.bytes);
        }

        /**
         * One grouped query for the 14-day revenue sparkline across the whole page — no N+1. Each
         * (tenant, day) revenue lands in the tenant's pre-zeroed array at the day's offset from the
         * window start. `= ANY(:ids)` (not `IN (...)`) because Knex won't expand a named array
         * binding inside `IN`; the day interval is an inlined literal (compile-time constant).
         */
        const sparkFrom = DateTime.utc()
            .minus({ days: SPARK_DAYS - 1 })
            .startOf("day");
        const sparkRows = (
            await admin().rawQuery(
                `SELECT tenant_id, date_trunc('day', created_at)::date AS day, COALESCE(SUM(grand_total), 0)::bigint AS rev
                 FROM orders
                 WHERE deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} AND status IN ${COUNTED_SQL}
                   AND created_at >= now() - interval '${SPARK_DAYS} days' AND tenant_id = ANY(:ids)
                 GROUP BY 1, 2`,
                { ids: tenantIds },
            )
        ).rows as Array<{ tenant_id: string; day: string | Date; rev: string }>;
        for (const row of sparkRows) {
            const entry = out.get(Number(row.tenant_id));
            if (!entry) continue;
            const dayIso = typeof row.day === "string" ? row.day : DateTime.fromJSDate(row.day).toISODate();
            if (dayIso === null) continue;
            const index = Math.round(DateTime.fromISO(dayIso, { zone: "utc" }).diff(sparkFrom, "days").days);
            if (index >= 0 && index < SPARK_DAYS) entry.spark[index] = Number(row.rev);
        }

        return out;
    }

    /**
     * Lifetime usage counters for a single tenant — the numbers shown against the plan limits on
     * the tenant detail screen. Counts exclude soft-deleted rows; storage is the live media sum.
     */
    async tenantUsageCounters(tenantId: number): Promise<TenantUsage> {
        const count = async (sql: string) => Number((await admin().rawQuery(sql, { id: tenantId })).rows[0].n);
        const products = await count(
            `SELECT COUNT(*)::bigint AS n FROM products WHERE tenant_id = :id AND deleted_at IS NULL AND ${notSampleRecordSql("product", "products")}`,
        );
        const ordersTotal = await count(
            `SELECT COUNT(*)::bigint AS n FROM orders WHERE tenant_id = :id AND deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()}`,
        );
        const customersTotal = await count(
            `SELECT COUNT(*)::bigint AS n FROM customers WHERE tenant_id = :id AND deleted_at IS NULL AND ${notSampleRecordSql("customer", "customers")}`,
        );
        const storageBytes = await count(
            `SELECT COALESCE(SUM(size_bytes), 0)::bigint AS n FROM media WHERE tenant_id = :id AND ${notSampleRecordSql("media", "media")}`,
        );
        const monthStart = DateTime.now().setZone(OPS_TZ).startOf("month").toUTC().toISO()!;
        const ordersThisMonth = Number(
            (
                await admin().rawQuery(
                    `SELECT COUNT(*)::bigint AS n FROM orders WHERE tenant_id = :id AND deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} AND created_at >= :from`,
                    { id: tenantId, from: monthStart },
                )
            ).rows[0].n,
        );
        const owners = await count(
            `SELECT COUNT(*)::bigint AS n FROM users WHERE tenant_id = :id AND role = 'owner' AND deleted_at IS NULL`,
        );
        const members = await count(
            `SELECT COUNT(*)::bigint AS n FROM users WHERE tenant_id = :id AND role <> 'customer' AND deleted_at IS NULL`,
        );
        return { products, ordersTotal, ordersThisMonth, customersTotal, owners, members, storageBytes };
    }

    /**
     * Per-tenant native metrics over a date range: headline KPIs plus a daily/weekly/monthly time
     * series of revenue, orders, and new customers. Mirrors the admin sales-series bucketing
     * (`date_trunc(unit, created_at)`) but scoped to one tenant on the admin connection.
     */
    async tenantMetrics(
        tenantId: number,
        from: DateTime,
        to: DateTime,
        unit: SeriesUnit,
        currencyCode: string,
    ): Promise<TenantMetrics> {
        const fromIso = from.toISO()!;
        const toIso = to.toISO()!;
        const step = unit === "day" ? "1 day" : unit === "week" ? "1 week" : "1 month";

        const totals = (
            await admin().rawQuery(
                `SELECT COUNT(*)::bigint AS orders, COALESCE(SUM(grand_total), 0)::bigint AS revenue
                 FROM orders
                 WHERE deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} AND status IN ${COUNTED_SQL}
                   AND tenant_id = :tenantId AND created_at >= :from AND created_at <= :to`,
                { tenantId, from: fromIso, to: toIso },
            )
        ).rows[0] as { orders: string; revenue: string };

        const customersNew = Number(
            (
                await admin().rawQuery(
                    `SELECT COUNT(*)::bigint AS n FROM customers
                     WHERE deleted_at IS NULL AND ${notSampleRecordSql("customer", "customers")} AND tenant_id = :tenantId AND created_at >= :from AND created_at <= :to`,
                    { tenantId, from: fromIso, to: toIso },
                )
            ).rows[0].n,
        );
        const customersTotal = Number(
            (
                await admin().rawQuery(
                    `SELECT COUNT(*)::bigint AS n FROM customers WHERE deleted_at IS NULL AND ${notSampleRecordSql("customer", "customers")} AND tenant_id = :tenantId`,
                    { tenantId },
                )
            ).rows[0].n,
        );
        const storageBytes = Number(
            (
                await admin().rawQuery(
                    `SELECT COALESCE(SUM(size_bytes), 0)::bigint AS n FROM media WHERE tenant_id = :tenantId AND ${notSampleRecordSql("media", "media")}`,
                    { tenantId },
                )
            ).rows[0].n,
        );

        /**
         * Left-join the order/customer aggregates onto a dense `generate_series` of buckets so the
         * series has a row for every period even when nothing happened — the chart draws a flat
         * segment instead of collapsing the gap.
         */
        const seriesRows = (
            await admin().rawQuery(
                `WITH buckets AS (
                     SELECT generate_series(date_trunc(:unit, :from::timestamptz),
                                            date_trunc(:unit, :to::timestamptz),
                                            :step::interval) AS bucket
                 ),
                 sales AS (
                     SELECT date_trunc(:unit, created_at) AS bucket,
                            COUNT(*)::bigint AS orders,
                            COALESCE(SUM(grand_total), 0)::bigint AS revenue
                     FROM orders
                     WHERE deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND ${notSampleOrderSql()} AND status IN ${COUNTED_SQL}
                       AND tenant_id = :tenantId AND created_at >= :from AND created_at <= :to
                     GROUP BY 1
                 ),
                 newcust AS (
                     SELECT date_trunc(:unit, created_at) AS bucket, COUNT(*)::bigint AS n
                     FROM customers
                     WHERE deleted_at IS NULL AND ${notSampleRecordSql("customer", "customers")} AND tenant_id = :tenantId AND created_at >= :from AND created_at <= :to
                     GROUP BY 1
                 )
                 SELECT b.bucket::date AS day,
                        COALESCE(s.revenue, 0)::bigint AS revenue,
                        COALESCE(s.orders, 0)::bigint AS orders,
                        COALESCE(c.n, 0)::bigint AS new_customers
                 FROM buckets b
                 LEFT JOIN sales s ON s.bucket = b.bucket
                 LEFT JOIN newcust c ON c.bucket = b.bucket
                 ORDER BY b.bucket ASC`,
                { unit, step, tenantId, from: fromIso, to: toIso },
            )
        ).rows as Array<{ day: string | Date; revenue: string; orders: string; new_customers: string }>;

        const series: TenantMetricsSeriesPoint[] = seriesRows.map((r) => ({
            day: typeof r.day === "string" ? r.day : DateTime.fromJSDate(r.day as Date).toISODate()!,
            revenue: Number(r.revenue),
            orders: Number(r.orders),
            newCustomers: Number(r.new_customers),
        }));

        return {
            range: { from: fromIso, to: toIso, unit },
            currencyCode,
            kpis: {
                revenue: Number(totals.revenue),
                orders: Number(totals.orders),
                customersNew,
                customersTotal,
                storageBytes,
            },
            series,
        };
    }
}

function sumPoints(points: Array<{ amount: number }>): number {
    return points.reduce((total, point) => total + point.amount, 0);
}

export default FleetMetricsService;
