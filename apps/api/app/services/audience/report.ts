import { DateTime } from "luxon";

import { AUDIENCE_TZ } from "#services/audience/rollup";
import {
    foldIntoBuckets,
    type IntervalUnit,
    periodBuckets,
    type ReportBucket,
    type ReportCalendar,
    resolveInterval,
    toReportPeriod,
} from "#services/reports/report_period";
import { currentTrx } from "#services/tenant_context";

/**
 * Audience report reads (`/api/v1/admin/reports/audience*`). Everything comes from the
 * `analytics_daily` rollup except the window's **visitors**, which are an exact
 * `COUNT(DISTINCT visitor_hash)` over the window's sessions (unique visitors don't add up across
 * days). Every query runs on the request transaction, so RLS scopes it to the shop.
 *
 * Shares and rates are fractions (`0..1`), rounded to 4 places; money is integer minor units.
 * Conversion = visits that placed an order (linked through the checkout success page) ÷ visits.
 */

/** An inclusive range of Tehran calendar days (`YYYY-MM-DD`). */
export interface DayRange {
    from: string;
    to: string;
}

/**
 * The report window's calendar days. The admin sends shop days (`2026-11-01`; a legacy end-of-day
 * `2026-11-30T23:59:59.999Z` is read by its date part), read in the shop's timezone. Returns `null`
 * for an unparsable, inverted or over-long window (the sales reports' rule, `toReportPeriod`).
 */
export function toDayRange(fromStr: string, toStr: string): DayRange | null {
    const period = toReportPeriod(fromStr, toStr);
    return period === null ? null : { from: period.from, to: period.to };
}

/** Interval bucket for a day range (same thresholds as the sales reports). */
export function audienceInterval(range: DayRange, requested?: IntervalUnit | null): IntervalUnit {
    const days = DateTime.fromISO(range.to).diff(DateTime.fromISO(range.from), "days").days + 1;
    return resolveInterval(days, requested);
}

export interface AudienceTotals {
    visitors: number;
    sessions: number;
    pageviews: number;
    bounce_rate: number;
    pages_per_session: number;
    mobile_share: number;
    tablet_share: number;
    desktop_share: number;
    member_share: number;
    new_visitor_share: number;
    checkout_rate: number;
    conversion_rate: number;
    orders: number;
    revenue: number;
    avg_order_value: number;
}

export interface AudienceBreakdownRow {
    key: string;
    sessions: number;
    share: number;
    pageviews: number;
    bounce_rate: number;
    checkout_sessions: number;
    orders: number;
    conversion_rate: number;
    revenue: number;
    avg_order_value: number;
}

export interface AudienceSegmentRow extends AudienceBreakdownRow {
    device: string;
    audience: string;
    /** This segment's share of its device's visits. */
    device_share: number;
}

export interface AudienceIntervalPoint {
    date: string;
    date_end: string;
    visitors: number;
    sessions: number;
    pageviews: number;
    mobile: number;
    tablet: number;
    desktop: number;
    orders: number;
}

export interface AudienceWindow {
    totals: AudienceTotals;
    intervals: AudienceIntervalPoint[];
    devices: AudienceBreakdownRow[];
    os: AudienceBreakdownRow[];
    browsers: AudienceBreakdownRow[];
    screens: AudienceBreakdownRow[];
    languages: AudienceBreakdownRow[];
    sources: AudienceBreakdownRow[];
    visitor_types: AudienceBreakdownRow[];
    audiences: AudienceBreakdownRow[];
    segments: AudienceSegmentRow[];
    rolled_up_at: string | null;
}

interface AggRow {
    dimension: string;
    key: string;
    sessions: string | number;
    pageviews: string | number;
    bounces: string | number;
    checkout_sessions: string | number;
    orders: string | number;
    revenue: string | number;
}

const n = (v: string | number | null | undefined): number => Number(v ?? 0);
const ratio = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 10_000) / 10_000 : 0);

/** Fixed display orders for the small closed dimensions (everything else ranks by sessions). */
const FIXED_ORDER: Record<string, string[]> = {
    device: ["mobile", "desktop", "tablet"],
    visitor: ["new", "returning"],
    audience: ["guest", "member"],
    screen: ["xs", "sm", "md", "lg", "xl", "unknown"],
};

function breakdownRow(row: AggRow, totalSessions: number): AudienceBreakdownRow {
    const sessions = n(row.sessions);
    const orders = n(row.orders);
    const revenue = n(row.revenue);
    return {
        key: row.key,
        sessions,
        share: ratio(sessions, totalSessions),
        pageviews: n(row.pageviews),
        bounce_rate: ratio(n(row.bounces), sessions),
        checkout_sessions: n(row.checkout_sessions),
        orders,
        conversion_rate: ratio(orders, sessions),
        revenue,
        avg_order_value: orders > 0 ? Math.round(revenue / orders) : 0,
    };
}

function sortRows(dimension: string, rows: AudienceBreakdownRow[]): AudienceBreakdownRow[] {
    const fixed = FIXED_ORDER[dimension];
    if (fixed) {
        const present = new Map(rows.map((row) => [row.key, row]));
        const zero = (key: string): AudienceBreakdownRow => ({
            key,
            sessions: 0,
            share: 0,
            pageviews: 0,
            bounce_rate: 0,
            checkout_sessions: 0,
            orders: 0,
            conversion_rate: 0,
            revenue: 0,
            avg_order_value: 0,
        });
        const ordered = fixed.filter((key) => key !== "unknown" || present.has(key)).map((key) => present.get(key) ?? zero(key));
        return [...ordered, ...rows.filter((row) => !fixed.includes(row.key))];
    }
    return [...rows].sort((a, b) => b.sessions - a.sessions || a.key.localeCompare(b.key));
}

/**
 * The window's exact unique visitors, and the uniques per bucket for the trend (uniques don't add
 * up across days, so each bucket is counted over its own days in SQL).
 */
async function uniqueVisitors(range: DayRange, buckets: ReportBucket[]) {
    const fromTs = DateTime.fromISO(range.from, { zone: AUDIENCE_TZ }).toUTC().toISO()!;
    const toTs = DateTime.fromISO(range.to, { zone: AUDIENCE_TZ }).plus({ days: 1 }).toUTC().toISO()!;
    const total = await currentTrx().rawQuery<{ rows: Array<{ visitors: string | number }> }>(
        "SELECT COUNT(DISTINCT visitor_hash) AS visitors FROM analytics_sessions WHERE started_at >= ? AND started_at < ?",
        [fromTs, toTs],
    );
    const perBucket = await currentTrx().rawQuery<{ rows: Array<{ bucket: string; visitors: string | number }> }>(
        `WITH b AS (SELECT * FROM jsonb_to_recordset(?::jsonb) AS b(start date, "end" date))
         SELECT to_char(b.start, 'YYYY-MM-DD') AS bucket, COUNT(DISTINCT s.visitor_hash) AS visitors
         FROM b
         INNER JOIN analytics_sessions s ON (s.started_at AT TIME ZONE ?)::date BETWEEN b.start AND b."end"
         WHERE s.started_at >= ? AND s.started_at < ?
         GROUP BY 1`,
        [JSON.stringify(buckets), AUDIENCE_TZ, fromTs, toTs],
    );
    const byBucket = new Map(perBucket.rows.map((row) => [row.bucket, n(row.visitors)]));
    return { total: n(total.rows[0]?.visitors), byBucket };
}

/** Aggregate the rollup for a window: one grouped read for every dimension. */
async function aggregate(range: DayRange): Promise<{ rows: AggRow[]; rolledUpAt: string | null }> {
    const { rows } = await currentTrx().rawQuery<{ rows: AggRow[] }>(
        `SELECT dimension, key, SUM(sessions) AS sessions, SUM(pageviews) AS pageviews, SUM(bounces) AS bounces,
                SUM(checkout_sessions) AS checkout_sessions, SUM(orders) AS orders, SUM(revenue) AS revenue
         FROM analytics_daily
         WHERE day BETWEEN ? AND ? AND dimension <> 'page' AND dimension <> 'landing' AND dimension <> 'referrer'
           AND dimension <> 'campaign'
         GROUP BY dimension, key`,
        [range.from, range.to],
    );
    const fresh = await currentTrx().rawQuery<{ rows: Array<{ at: Date | string | null }> }>(
        "SELECT MAX(computed_at) AS at FROM analytics_daily WHERE day BETWEEN ? AND ?",
        [range.from, range.to],
    );
    const at = fresh.rows[0]?.at ?? null;
    return { rows, rolledUpAt: at === null ? null : new Date(at).toISOString() };
}

type DailyTraffic = Omit<AudienceIntervalPoint, "date" | "date_end" | "visitors">;

function zeroTraffic(): DailyTraffic {
    return { sessions: 0, pageviews: 0, mobile: 0, tablet: 0, desktop: 0, orders: 0 };
}

function addTraffic(into: DailyTraffic, day: DailyTraffic): void {
    for (const key of Object.keys(into) as (keyof DailyTraffic)[]) into[key] += day[key];
}

/** The rollup's per-day visits / pageviews / orders and visits per device, folded into the window's buckets. */
async function intervalSeries(range: DayRange, buckets: ReportBucket[], visitors: Map<string, number>) {
    const { rows } = await currentTrx().rawQuery<{
        rows: Array<{
            day: string;
            dimension: string;
            key: string;
            sessions: string | number;
            pageviews: string | number;
            orders: string | number;
        }>;
    }>(
        `SELECT to_char(day, 'YYYY-MM-DD') AS day, dimension, key,
                SUM(sessions) AS sessions, SUM(pageviews) AS pageviews, SUM(orders) AS orders
         FROM analytics_daily
         WHERE day BETWEEN ? AND ? AND dimension IN ('total', 'device')
         GROUP BY 1, 2, 3`,
        [range.from, range.to],
    );
    const daily = new Map<string, DailyTraffic>();
    for (const row of rows) {
        const point = daily.get(row.day) ?? zeroTraffic();
        if (row.dimension === "total") {
            point.sessions = n(row.sessions);
            point.pageviews = n(row.pageviews);
            point.orders = n(row.orders);
        } else if (row.dimension === "device" && (row.key === "mobile" || row.key === "tablet" || row.key === "desktop")) {
            point[row.key] = n(row.sessions);
        }
        daily.set(row.day, point);
    }
    return foldIntoBuckets(buckets, daily, zeroTraffic, addTraffic).map(({ bucket, value }): AudienceIntervalPoint => ({
        date: bucket.start,
        date_end: bucket.end,
        visitors: visitors.get(bucket.start) ?? 0,
        ...value,
    }));
}

/**
 * The whole Audience picture for a window: totals, a zero-filled interval series (visitors,
 * visits, pageviews, visits per device, orders), every breakdown and the guest / member × device
 * segments.
 */
export async function computeAudienceWindow(
    range: DayRange,
    unit: IntervalUnit,
    calendar: ReportCalendar = "jalali",
): Promise<AudienceWindow> {
    const buckets = periodBuckets(range, unit, calendar);
    const [{ rows, rolledUpAt }, visitors] = await Promise.all([aggregate(range), uniqueVisitors(range, buckets)]);
    const intervals = await intervalSeries(range, buckets, visitors.byBucket);

    const byDim = new Map<string, AggRow[]>();
    for (const row of rows) byDim.set(row.dimension, [...(byDim.get(row.dimension) ?? []), row]);
    const total = byDim.get("total")?.[0];
    const sessions = n(total?.sessions);
    const breakdown = (dimension: string) =>
        sortRows(
            dimension,
            (byDim.get(dimension) ?? []).map((row) => breakdownRow(row, sessions)),
        );

    const devices = breakdown("device");
    const audiences = breakdown("audience");
    const visitorTypes = breakdown("visitor");
    const share = (list: AudienceBreakdownRow[], key: string) => list.find((row) => row.key === key)?.share ?? 0;

    const deviceSessions = new Map(devices.map((row) => [row.key, row.sessions]));
    const segments: AudienceSegmentRow[] = [];
    for (const device of ["mobile", "desktop", "tablet"]) {
        for (const audience of ["guest", "member"]) {
            const raw = (byDim.get("device_audience") ?? []).find((row) => row.key === `${device}:${audience}`);
            const base = breakdownRow(
                raw ?? {
                    dimension: "device_audience",
                    key: `${device}:${audience}`,
                    sessions: 0,
                    pageviews: 0,
                    bounces: 0,
                    checkout_sessions: 0,
                    orders: 0,
                    revenue: 0,
                },
                sessions,
            );
            segments.push({ ...base, device, audience, device_share: ratio(base.sessions, deviceSessions.get(device) ?? 0) });
        }
    }

    const orders = n(total?.orders);
    const revenue = n(total?.revenue);
    const pageviews = n(total?.pageviews);
    return {
        totals: {
            visitors: visitors.total,
            sessions,
            pageviews,
            bounce_rate: ratio(n(total?.bounces), sessions),
            pages_per_session: sessions > 0 ? Math.round((pageviews / sessions) * 100) / 100 : 0,
            mobile_share: share(devices, "mobile"),
            tablet_share: share(devices, "tablet"),
            desktop_share: share(devices, "desktop"),
            member_share: share(audiences, "member"),
            new_visitor_share: share(visitorTypes, "new"),
            checkout_rate: ratio(n(total?.checkout_sessions), sessions),
            conversion_rate: ratio(orders, sessions),
            orders,
            revenue,
            avg_order_value: orders > 0 ? Math.round(revenue / orders) : 0,
        },
        intervals,
        devices,
        os: breakdown("os"),
        browsers: breakdown("browser"),
        screens: breakdown("screen"),
        languages: breakdown("language"),
        sources: breakdown("source"),
        visitor_types: visitorTypes,
        audiences,
        segments,
        rolled_up_at: rolledUpAt,
    };
}

export type AudienceTableSort = "sessions" | "orders" | "conversion_rate" | "pageviews";

export interface AudienceTableOptions {
    orderBy: AudienceTableSort;
    orderDir: "asc" | "desc";
    page: number;
    limit: number;
}

const SORT_SQL: Record<AudienceTableSort, string> = {
    sessions: "SUM(sessions)",
    orders: "SUM(orders)",
    pageviews: "SUM(pageviews)",
    conversion_rate: "(CASE WHEN SUM(sessions) > 0 THEN SUM(orders)::numeric / SUM(sessions) ELSE 0 END)",
};

/** One dimension's rows for the window, paginated in SQL (landing pages / sources can be long). */
async function dimensionTable(dimension: string, range: DayRange, options: AudienceTableOptions) {
    const totalRes = await currentTrx().rawQuery<{ rows: Array<{ sessions: string | number }> }>(
        "SELECT COALESCE(SUM(sessions), 0) AS sessions FROM analytics_daily WHERE day BETWEEN ? AND ? AND dimension = 'total'",
        [range.from, range.to],
    );
    const windowSessions = n(totalRes.rows[0]?.sessions);
    const dir = options.orderDir === "asc" ? "ASC" : "DESC";
    const order = SORT_SQL[options.orderBy];
    const { rows } = await currentTrx().rawQuery<{ rows: Array<AggRow & { total_count: string | number }> }>(
        `SELECT dimension, key, SUM(sessions) AS sessions, SUM(pageviews) AS pageviews, SUM(bounces) AS bounces,
                SUM(checkout_sessions) AS checkout_sessions, SUM(orders) AS orders, SUM(revenue) AS revenue,
                COUNT(*) OVER () AS total_count
         FROM analytics_daily
         WHERE day BETWEEN ? AND ? AND dimension = ?
         GROUP BY dimension, key
         ORDER BY ${order} ${dir}, key ASC
         LIMIT ? OFFSET ?`,
        [range.from, range.to, dimension, options.limit, (options.page - 1) * options.limit],
    );
    const total = n(rows[0]?.total_count);
    return {
        rows: rows.map((row) => breakdownRow(row, windowSessions)),
        meta: { page: options.page, limit: options.limit, total, lastPage: Math.max(1, Math.ceil(total / options.limit)) },
    };
}

export interface AudienceSourceRow extends AudienceBreakdownRow {
    source: string;
    name: string | null;
}

/** Traffic sources by name (`instagram`, `torob`, a referring host, …) with their category. */
export async function computeAudienceSources(range: DayRange, options: AudienceTableOptions) {
    const result = await dimensionTable("referrer", range, options);
    const data: AudienceSourceRow[] = result.rows.map((row) => {
        const [source, ...rest] = row.key.split(":");
        const name = rest.join(":");
        return { ...row, source: source ?? "direct", name: name || null };
    });
    return { data, meta: result.meta };
}

export interface AudiencePageRow extends AudienceBreakdownRow {
    path: string;
}

/**
 * Pages: `landing` = where visits started (sessions, bounce, conversion of those visits);
 * `page` = every page viewed (pageviews and the visits that viewed it; conversion is not
 * attributed to a mid-visit page).
 */
export async function computeAudiencePages(range: DayRange, kind: "landing" | "page", options: AudienceTableOptions) {
    const result = await dimensionTable(kind, range, options);
    const data: AudiencePageRow[] = result.rows.map((row) => ({ ...row, path: row.key }));
    return { data, meta: result.meta };
}
