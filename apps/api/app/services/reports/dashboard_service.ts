import { DateTime } from "luxon";

import { AUDIENCE_TZ } from "#services/audience/rollup";
import { defaultLowStockThreshold, lowStockRowSql } from "#services/catalog/stock_availability";
import { ORDER_LISTED_O_SQL, ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import {
    fallbackLocale,
    LATEST_NAME_SNAPSHOT_SQL,
    LATEST_SKU_SNAPSHOT_SQL,
    PRODUCT_NAME_LATERAL_SQL,
    PRODUCT_NAME_SQL,
    PRODUCT_SKU_SQL,
} from "#services/reports/product_label";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The admin dashboard's numbers, in one batched read (`GET /api/v1/admin/reports/dashboard`).
 *
 * **Days are shop days.** Every "today", every daily bucket and every window edge is a calendar day
 * in the shop's timezone (Asia/Tehran, the same zone the audience reports use), never UTC: an order
 * placed at 01:00 Tehran belongs to that Tehran day. Buckets are `(ts AT TIME ZONE tz)::date` against
 * a `generate_series` of dates, so empty days come back as zeros.
 *
 * **Window.** `days` (7 / 14 / 30 / 90) ending today, inclusive; the previous period is the `days`
 * days just before it. Today is a partial day, so today-vs-yesterday compares a partial day with a
 * full one — the same as every commerce dashboard's "today" tile.
 *
 * **Definitions** (minor units, integers):
 * - *placed orders*: every order except drafts and failed payments.
 * - *revenue*: Σ `grand_total` of paid orders (`processing`, `completed`, `refunded`, the analytics
 *   reports' counted statuses), bucketed by `created_at`.
 * - *awaiting shipment*: orders in `processing` (paid, not yet completed); *overdue* when paid more
 *   than {@link OVERDUE_HOURS} hours ago.
 * - *average processing time*: paid → completed, over orders completed in the window.
 * - *cancellation rate*: cancelled ÷ placed, over orders placed in the window (and the previous one).
 * - *top products*: units sold on `processing` + `completed` orders in the window (the top-products
 *   report's statuses); *low stock* when the product is out of stock or has a low-stock row.
 *
 * Every statement filters `tenant_id` explicitly as well as riding the RLS-scoped request
 * transaction, so the numbers are correct on any connection.
 */

export const DASHBOARD_TZ = AUDIENCE_TZ;
export const DASHBOARD_RANGES = [7, 14, 30, 90] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];

/** A paid order still unshipped after this many hours is flagged as overdue. */
export const OVERDUE_HOURS = 48;
const TOP_PRODUCTS_LIMIT = 5;

const PAID_SQL = "('processing','completed','refunded')";
const NOT_PLACED_SQL = "('draft','failed')";

export interface DashboardDelta {
    value: number;
    previous: number;
    /** `(value − previous) ÷ previous`, `null` when there is nothing to compare with. */
    change: number | null;
    series: number[];
}

export interface DashboardSalesPoint {
    date: string;
    revenue: number;
    orders: number;
    previous_date: string;
    previous_revenue: number;
}

export interface DashboardTopProduct {
    product_id: number;
    name: string;
    sku: string | null;
    units: number;
    revenue: number;
    image_url: string | null;
    low_stock: boolean;
}

export interface DashboardSummary {
    generated_at: string;
    timezone: string;
    today: string;
    range: {
        days: number;
        start_date: string;
        end_date: string;
        previous_start_date: string;
        previous_end_date: string;
    };
    kpis: {
        orders_today: DashboardDelta;
        revenue_today: DashboardDelta;
        awaiting_shipment: { value: number; overdue: number; series: number[] };
        new_customers: DashboardDelta;
    };
    sales: {
        total: number;
        previous_total: number;
        change: number | null;
        orders: number;
        series: DashboardSalesPoint[];
    };
    statuses: { total: number; rows: { status: string; count: number }[] };
    operations: {
        avg_processing_hours: number | null;
        cancellation_rate: number | null;
        previous_cancellation_rate: number | null;
        overdue_orders: number;
    };
    top_products: DashboardTopProduct[];
    low_stock_bestsellers: number;
}

interface DailyRow {
    day: string | Date;
    placed: string | number;
    revenue: string | number;
    cancelled: string | number;
    paid: string | number;
    customers: string | number;
}

interface SnapshotRow {
    awaiting: string | number;
    overdue: string | number;
    avg_processing_seconds: string | number | null;
}

interface TopRow {
    product_id: string | number;
    name: string;
    sku: string | null;
    units: string | number;
    revenue: string | number;
    image_url: string | null;
    low_stock: boolean;
}

const num = (value: string | number | null | undefined): number => Number(value ?? 0);

/** `(current − previous) ÷ previous`, rounded to 4 places; `null` when previous is zero. */
export function relativeChange(current: number, previous: number): number | null {
    if (previous === 0) return null;
    return Math.round(((current - previous) / previous) * 10_000) / 10_000;
}

function isoDay(value: string | Date): string {
    if (value instanceof Date) return DateTime.fromJSDate(value, { zone: "utc" }).toISODate()!;
    return value.slice(0, 10);
}

/** The window edges for `days` ending on `today` (a shop-day ISO date). */
export function dashboardWindow(days: number, now: DateTime = DateTime.now()) {
    const today = now.setZone(DASHBOARD_TZ).startOf("day");
    const start = today.minus({ days: days - 1 });
    const previousStart = start.minus({ days });
    return {
        today,
        start,
        previousStart,
        previousEnd: start.minus({ days: 1 }),
        /** The instant the day after today begins: the exclusive upper bound of every window. */
        endExclusive: today.plus({ days: 1 }),
    };
}

export async function computeDashboardSummary(
    days: DashboardRange,
    locale: string,
    now: DateTime = DateTime.now(),
): Promise<DashboardSummary> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    const win = dashboardWindow(days, now);
    const tz = DASHBOARD_TZ;
    const from = win.previousStart.toJSDate();
    const to = win.endExclusive.toJSDate();
    const start = win.start.toJSDate();

    /** One pass over the two periods: placed / paid / cancelled orders, revenue and new customers per shop day. */
    const daily = await trx.rawQuery<{ rows: DailyRow[] }>(
        `
        WITH days AS (
            SELECT d::date AS day FROM generate_series(:fromDate::date, :toDate::date, interval '1 day') d
        ),
        o AS (
            SELECT (created_at AT TIME ZONE :tz)::date AS day,
                   COUNT(*) FILTER (WHERE status NOT IN ${NOT_PLACED_SQL}) AS placed,
                   COALESCE(SUM(grand_total) FILTER (WHERE status IN ${PAID_SQL}), 0) AS revenue,
                   COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled
            FROM orders
            WHERE tenant_id = :tenant AND deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND NOT placed_by_staff AND created_at >= :from AND created_at < :to
            GROUP BY 1
        ),
        p AS (
            SELECT (date_paid_at AT TIME ZONE :tz)::date AS day, COUNT(*) AS paid
            FROM orders
            WHERE tenant_id = :tenant AND deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND NOT placed_by_staff AND date_paid_at >= :from AND date_paid_at < :to
            GROUP BY 1
        ),
        c AS (
            SELECT (created_at AT TIME ZONE :tz)::date AS day, COUNT(*) AS customers
            FROM customers
            WHERE tenant_id = :tenant AND deleted_at IS NULL AND created_at >= :from AND created_at < :to
            GROUP BY 1
        )
        SELECT to_char(days.day, 'YYYY-MM-DD') AS day,
               COALESCE(o.placed, 0) AS placed,
               COALESCE(o.revenue, 0) AS revenue,
               COALESCE(o.cancelled, 0) AS cancelled,
               COALESCE(p.paid, 0) AS paid,
               COALESCE(c.customers, 0) AS customers
        FROM days
        LEFT JOIN o ON o.day = days.day
        LEFT JOIN p ON p.day = days.day
        LEFT JOIN c ON c.day = days.day
        ORDER BY days.day
        `,
        {
            fromDate: win.previousStart.toISODate()!,
            toDate: win.today.toISODate()!,
            tz,
            tenant,
            from,
            to,
        },
    );

    /**
     * The current snapshot: the fulfilment queue, plus paid → completed time over the window. Staff
     * orders (D21) stay in the queue (someone still has to ship or cancel them); every sales figure
     * above and below leaves them out.
     */
    const snapshot = await trx.rawQuery<{ rows: SnapshotRow[] }>(
        `
        SELECT
            (SELECT COUNT(*) FROM orders
              WHERE tenant_id = :tenant AND deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND status = 'processing') AS awaiting,
            (SELECT COUNT(*) FROM orders
              WHERE tenant_id = :tenant AND deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND status = 'processing'
                AND COALESCE(date_paid_at, created_at) < now() - make_interval(hours => :overdueHours)) AS overdue,
            (SELECT AVG(EXTRACT(EPOCH FROM (date_completed_at - COALESCE(date_paid_at, created_at))))
               FROM orders
              WHERE tenant_id = :tenant AND deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND date_completed_at IS NOT NULL
                AND date_completed_at >= :start AND date_completed_at < :to
                AND date_completed_at >= COALESCE(date_paid_at, created_at)) AS avg_processing_seconds
        `,
        { tenant, start, to, overdueHours: OVERDUE_HOURS },
    );

    const statuses = await trx.rawQuery<{ rows: { status: string; count: string | number }[] }>(
        `
        SELECT status::text AS status, COUNT(*) AS count
        FROM orders
        WHERE tenant_id = :tenant AND deleted_at IS NULL AND ${ORDER_LISTED_SQL} AND NOT placed_by_staff AND status <> 'draft'
          AND created_at >= :start AND created_at < :to
        GROUP BY status
        ORDER BY COUNT(*) DESC, status
        `,
        { tenant, start, to },
    );

    const threshold = await defaultLowStockThreshold();
    const top = await trx.rawQuery<{ rows: TopRow[] }>(
        `
        WITH agg AS (
            SELECT li.product_id,
                   SUM(li.quantity)::int AS units,
                   SUM(li.total)::bigint AS revenue,
                   ${LATEST_NAME_SNAPSHOT_SQL} AS snapshot_name,
                   ${LATEST_SKU_SNAPSHOT_SQL} AS snapshot_sku
            FROM order_line_items li
            INNER JOIN orders o ON o.id = li.order_id
            WHERE o.tenant_id = :tenant AND o.deleted_at IS NULL AND ${ORDER_LISTED_O_SQL} AND NOT o.placed_by_staff
              AND o.status IN ('processing', 'completed')
              AND o.created_at >= :start AND o.created_at < :to
              AND li.product_id IS NOT NULL
            GROUP BY li.product_id
            ORDER BY units DESC, revenue DESC, li.product_id ASC
            LIMIT :limit
        )
        SELECT agg.product_id,
               ${PRODUCT_NAME_SQL} AS name,
               ${PRODUCT_SKU_SQL} AS sku,
               agg.units,
               agg.revenue,
               img.image_url,
               (COALESCE(p.deleted_at IS NULL AND p.stock_status = 'outofstock', false) OR EXISTS (
                   SELECT 1 FROM inventory_items ii
                   WHERE ii.tenant_id = :tenant AND ii.product_id = agg.product_id
                     AND ${lowStockRowSql("ii", ":threshold")}
               )) AS low_stock
        FROM agg
        LEFT JOIN products p ON p.id = agg.product_id AND p.tenant_id = :tenant
        ${PRODUCT_NAME_LATERAL_SQL}
        LEFT JOIN LATERAL (
            SELECT COALESCE(m.attributes->'variants'->'thumbnail'->>'url', m.url) AS image_url
            FROM product_images pi
            INNER JOIN media m ON m.id = pi.media_id
            WHERE pi.product_id = agg.product_id
            ORDER BY pi.position ASC, pi.id ASC
            LIMIT 1
        ) img ON true
        ORDER BY agg.units DESC, agg.revenue DESC, agg.product_id ASC
        `,
        { tenant, start, to, locale, fallbackLocale: fallbackLocale(), threshold, limit: TOP_PRODUCTS_LIMIT },
    );

    return assembleSummary({
        days,
        win,
        daily: daily.rows,
        snapshot: snapshot.rows[0],
        statuses: statuses.rows,
        top: top.rows,
        generatedAt: now,
    });
}

/** Pure shaping of the four result sets — split out so the arithmetic is unit-testable. */
export function assembleSummary(input: {
    days: number;
    win: ReturnType<typeof dashboardWindow>;
    daily: DailyRow[];
    snapshot: SnapshotRow | undefined;
    statuses: { status: string; count: string | number }[];
    top: TopRow[];
    generatedAt: DateTime;
}): DashboardSummary {
    const { days, win } = input;
    const rows = input.daily.map((row) => ({
        day: isoDay(row.day),
        placed: num(row.placed),
        revenue: num(row.revenue),
        cancelled: num(row.cancelled),
        paid: num(row.paid),
        customers: num(row.customers),
    }));
    const previous = rows.slice(0, days);
    const current = rows.slice(days);
    const todayRow = current.at(-1);
    const yesterdayRow = rows.at(-2);
    const weekAgoRow = rows.at(-8);
    const sum = (list: typeof rows, key: "placed" | "revenue" | "cancelled") => list.reduce((total, row) => total + row[key], 0);

    const total = sum(current, "revenue");
    const previousTotal = sum(previous, "revenue");
    const placed = sum(current, "placed");
    const previousPlaced = sum(previous, "placed");
    const rate = (cancelled: number, of: number) => (of > 0 ? Math.round((cancelled / of) * 10_000) / 10_000 : null);

    const todayOrders = todayRow?.placed ?? 0;
    const yesterdayOrders = yesterdayRow?.placed ?? 0;
    const todayRevenue = todayRow?.revenue ?? 0;
    const yesterdayRevenue = yesterdayRow?.revenue ?? 0;
    const todayCustomers = todayRow?.customers ?? 0;
    const weekAgoCustomers = weekAgoRow?.customers ?? 0;

    const statusRows = input.statuses.map((row) => ({ status: row.status, count: num(row.count) }));
    const top = input.top.map((row) => ({
        product_id: num(row.product_id),
        name: row.name,
        sku: row.sku,
        units: num(row.units),
        revenue: num(row.revenue),
        image_url: row.image_url,
        low_stock: row.low_stock === true,
    }));
    const avgSeconds = input.snapshot?.avg_processing_seconds;
    const overdue = num(input.snapshot?.overdue);

    return {
        generated_at: input.generatedAt.toUTC().toISO()!,
        timezone: DASHBOARD_TZ,
        today: win.today.toISODate()!,
        range: {
            days,
            start_date: win.start.toISODate()!,
            end_date: win.today.toISODate()!,
            previous_start_date: win.previousStart.toISODate()!,
            previous_end_date: win.previousEnd.toISODate()!,
        },
        kpis: {
            orders_today: {
                value: todayOrders,
                previous: yesterdayOrders,
                change: relativeChange(todayOrders, yesterdayOrders),
                series: current.map((row) => row.placed),
            },
            revenue_today: {
                value: todayRevenue,
                previous: yesterdayRevenue,
                change: relativeChange(todayRevenue, yesterdayRevenue),
                series: current.map((row) => row.revenue),
            },
            awaiting_shipment: {
                value: num(input.snapshot?.awaiting),
                overdue,
                series: current.map((row) => row.paid),
            },
            new_customers: {
                value: todayCustomers,
                previous: weekAgoCustomers,
                change: relativeChange(todayCustomers, weekAgoCustomers),
                series: current.map((row) => row.customers),
            },
        },
        sales: {
            total,
            previous_total: previousTotal,
            change: relativeChange(total, previousTotal),
            orders: placed,
            series: current.map((row, index) => ({
                date: row.day,
                revenue: row.revenue,
                orders: row.placed,
                previous_date: previous[index]?.day ?? row.day,
                previous_revenue: previous[index]?.revenue ?? 0,
            })),
        },
        statuses: { total: statusRows.reduce((acc, row) => acc + row.count, 0), rows: statusRows },
        operations: {
            avg_processing_hours:
                avgSeconds === null || avgSeconds === undefined ? null : Math.round((num(avgSeconds) / 3600) * 10) / 10,
            cancellation_rate: rate(sum(current, "cancelled"), placed),
            previous_cancellation_rate: rate(sum(previous, "cancelled"), previousPlaced),
            overdue_orders: overdue,
        },
        top_products: top,
        low_stock_bestsellers: top.filter((row) => row.low_stock).length,
    };
}
