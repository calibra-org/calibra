import type { QueryClientContract, TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import type { DayRange } from "#services/audience/report";
import { AUDIENCE_TZ, VITALS_RETENTION_DAYS } from "#services/audience/rollup";
import {
    PAGE_TYPES,
    pageTypeOf,
    rateVital,
    type VitalMetric,
    VITAL_METRICS,
    VITAL_THRESHOLDS,
    type VitalRating,
    type VitalThreshold,
} from "#services/audience/vitals";
import { sampleRateFor } from "#services/audience/vitals_ingest";

/**
 * Web Vitals report reads: the admin Audience report's Speed card
 * (`GET /admin/reports/audience/vitals`, request transaction under RLS) and the console's Speed tab
 * + fleet column (`postgres_admin`). Every query filters `tenant_id` explicitly, so the same code is
 * correct under RLS and on the BYPASSRLS connection.
 *
 * **p75 over a window.** Percentiles don't add up across days. A window that lies inside the 30-day
 * raw retention is computed exactly from `analytics_vitals` (`exact: true`); an older window falls
 * back to the daily rollup, where the window's p75 is the sample-weighted mean of the daily p75s
 * (`exact: false`, an approximation the UI labels). Rating counts always add up exactly. The trend
 * is one exact p75 per day from the rollup.
 */

type Client = QueryClientContract | TransactionClientContract;

export interface VitalCell {
    metric: VitalMetric;
    p75: number | null;
    rating: VitalRating | null;
    samples: number;
    good: number;
    ni: number;
    poor: number;
}

export interface VitalSummary extends VitalCell {
    /** p75 over the equally long window just before, for the trend arrow. */
    previous_p75: number | null;
}

export interface VitalGroupRow {
    key: string;
    /** Page views measured: the largest sample count among the row's metrics. */
    views: number;
    metrics: VitalCell[];
}

export interface VitalPageRow extends VitalGroupRow {
    path: string;
    page_type: string;
    /** Poor samples ÷ samples over the three Core Web Vitals (LCP, INP, CLS), `0..1`. */
    poor_share: number;
}

export interface VitalIntervalPoint {
    date: string;
    samples: number;
    LCP: number | null;
    INP: number | null;
    CLS: number | null;
    FCP: number | null;
    TTFB: number | null;
}

export interface VitalsReport {
    metrics: VitalSummary[];
    devices: VitalGroupRow[];
    page_types: VitalGroupRow[];
    pages: VitalPageRow[];
    intervals: VitalIntervalPoint[];
    thresholds: VitalThreshold[];
    exact: boolean;
    has_data: boolean;
    rolled_up_at: string | null;
    /** Share of visitors measured right now (1, or 0.25 for a busy shop). */
    sample_rate: number;
}

interface AggRow {
    key: string;
    metric: VitalMetric;
    samples: string | number;
    p75: string | number | null;
    good: string | number;
    ni: string | number;
    poor: string | number;
}

/** Pages need this many Core Web Vitals samples before they can rank as "worst". */
export const MIN_PAGE_SAMPLES = 5;
const WORST_PAGES = 10;
const CORE: VitalMetric[] = ["LCP", "INP", "CLS"];
const DEVICES = ["mobile", "desktop", "tablet"];

const n = (value: string | number | null | undefined): number => Number(value ?? 0);

/** A p75 as reported: ms rounded to whole numbers, CLS to 3 decimals. */
export function roundVital(metric: VitalMetric, value: number): number {
    return metric === "CLS" ? Math.round(value * 1000) / 1000 : Math.round(value);
}

function cellOf(metric: VitalMetric, row: AggRow | undefined): VitalCell {
    const samples = n(row?.samples);
    const raw = row?.p75 === null || row?.p75 === undefined ? null : Number(row.p75);
    const p75 = samples > 0 && raw !== null && Number.isFinite(raw) ? roundVital(metric, raw) : null;
    return {
        metric,
        p75,
        rating: p75 === null ? null : rateVital(metric, p75),
        samples,
        good: n(row?.good),
        ni: n(row?.ni),
        poor: n(row?.poor),
    };
}

/** Group aggregate rows by key into one cell per metric, in the fixed metric order. */
function groupRows(rows: AggRow[]): Map<string, VitalCell[]> {
    const byKey = new Map<string, Map<VitalMetric, AggRow>>();
    for (const row of rows) {
        const key = String(row.key);
        if (!byKey.has(key)) byKey.set(key, new Map());
        byKey.get(key)!.set(row.metric, row);
    }
    const out = new Map<string, VitalCell[]>();
    for (const [key, metrics] of byKey) {
        out.set(
            key,
            VITAL_METRICS.map((metric) => cellOf(metric, metrics.get(metric))),
        );
    }
    return out;
}

const viewsOf = (cells: VitalCell[]): number => Math.max(0, ...cells.map((cell) => cell.samples));

/** Poor share across the Core Web Vitals of a row. */
export function corePoorShare(cells: VitalCell[]): number {
    const core = cells.filter((cell) => CORE.includes(cell.metric));
    const samples = core.reduce((sum, cell) => sum + cell.samples, 0);
    const poor = core.reduce((sum, cell) => sum + cell.poor, 0);
    return samples > 0 ? Math.round((poor / samples) * 10_000) / 10_000 : 0;
}

/** The first Tehran day whose raw samples are still kept. */
export function rawFloor(now: Date = new Date()): string {
    return DateTime.fromJSDate(now, { zone: AUDIENCE_TZ })
        .startOf("day")
        .minus({ days: VITALS_RETENTION_DAYS - 1 })
        .toISODate()!;
}

/** The window of the same length that ends the day before `range` starts. */
export function previousRange(range: DayRange): DayRange {
    const from = DateTime.fromISO(range.from, { zone: AUDIENCE_TZ });
    const to = DateTime.fromISO(range.to, { zone: AUDIENCE_TZ });
    const days = Math.round(to.diff(from, "days").days) + 1;
    return {
        from: from.minus({ days }).toISODate()!,
        to: from.minus({ days: 1 }).toISODate()!,
    };
}

/** Raw-table grouping expressions (closed set: never interpolated from input). */
const RAW_KEY = { total: "''", device: "device", page_type: "page_type", page: "path" } as const;
type Grouping = keyof typeof RAW_KEY;

/**
 * One aggregate per (key, metric) over a window for one shop: exact from raw samples when the
 * window is inside the raw retention, else sample-weighted from the daily rollup.
 */
async function aggregate(client: Client, tenantId: number, range: DayRange, grouping: Grouping, exact: boolean) {
    if (exact) {
        const from = DateTime.fromISO(range.from, { zone: AUDIENCE_TZ }).startOf("day");
        const to = DateTime.fromISO(range.to, { zone: AUDIENCE_TZ }).startOf("day").plus({ days: 1 });
        const result = await client.rawQuery<{ rows: AggRow[] }>(
            `SELECT ${RAW_KEY[grouping]} AS key, metric, COUNT(*) AS samples,
                    percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75,
                    COUNT(*) FILTER (WHERE rating = 'good') AS good,
                    COUNT(*) FILTER (WHERE rating = 'ni') AS ni,
                    COUNT(*) FILTER (WHERE rating = 'poor') AS poor
             FROM analytics_vitals
             WHERE tenant_id = ? AND occurred_at >= ? AND occurred_at < ?
             GROUP BY 1, 2`,
            [String(tenantId), from.toUTC().toISO()!, to.toUTC().toISO()!],
        );
        return result.rows;
    }
    const result = await client.rawQuery<{ rows: AggRow[] }>(
        `SELECT key, metric, SUM(samples) AS samples,
                SUM(p75 * samples) / NULLIF(SUM(samples), 0) AS p75,
                SUM(good) AS good, SUM(ni) AS ni, SUM(poor) AS poor
         FROM analytics_vitals_daily
         WHERE tenant_id = ? AND day BETWEEN ? AND ? AND dimension = ?
         GROUP BY key, metric`,
        [String(tenantId), range.from, range.to, grouping],
    );
    return result.rows;
}

/** Every Tehran day of a range, oldest first. */
function daysOf(range: DayRange): string[] {
    const days: string[] = [];
    let day = DateTime.fromISO(range.from, { zone: AUDIENCE_TZ });
    const end = DateTime.fromISO(range.to, { zone: AUDIENCE_TZ });
    while (day <= end && days.length < 800) {
        days.push(day.toISODate()!);
        day = day.plus({ days: 1 });
    }
    return days;
}

/** One p75 per metric per day from the rollup (the `total` dimension). */
async function intervals(client: Client, tenantId: number, range: DayRange): Promise<VitalIntervalPoint[]> {
    const result = await client.rawQuery<{
        rows: Array<{ day: string | Date; metric: VitalMetric; p75: string | number; samples: string | number }>;
    }>(
        `SELECT to_char(day, 'YYYY-MM-DD') AS day, metric, p75, samples
         FROM analytics_vitals_daily
         WHERE tenant_id = ? AND day BETWEEN ? AND ? AND dimension = 'total' AND key = ''`,
        [String(tenantId), range.from, range.to],
    );
    const byDay = new Map<string, VitalIntervalPoint>();
    for (const date of daysOf(range)) {
        byDay.set(date, { date, samples: 0, LCP: null, INP: null, CLS: null, FCP: null, TTFB: null });
    }
    for (const row of result.rows) {
        const point = byDay.get(String(row.day));
        if (!point) continue;
        point[row.metric] = roundVital(row.metric, Number(row.p75));
        point.samples = Math.max(point.samples, n(row.samples));
    }
    return [...byDay.values()];
}

/** The full Speed report for one shop over a window of Tehran days. */
export async function computeVitalsReport(
    client: Client,
    tenantId: number,
    range: DayRange,
    now: Date = new Date(),
): Promise<VitalsReport> {
    const floor = rawFloor(now);
    const exact = range.from >= floor;
    const previous = previousRange(range);
    const previousExact = previous.from >= floor;

    const [totals, prior, devices, pageTypes, pages, points, rolled, sampleRate] = await Promise.all([
        aggregate(client, tenantId, range, "total", exact),
        aggregate(client, tenantId, previous, "total", previousExact),
        aggregate(client, tenantId, range, "device", exact),
        aggregate(client, tenantId, range, "page_type", exact),
        aggregate(client, tenantId, range, "page", exact),
        intervals(client, tenantId, range),
        client.rawQuery<{ rows: Array<{ at: Date | string | null }> }>(
            `SELECT MAX(computed_at) AS at FROM analytics_vitals_daily WHERE tenant_id = ? AND day BETWEEN ? AND ?`,
            [String(tenantId), range.from, range.to],
        ),
        sampleRateFor(client, tenantId, now),
    ]);

    const totalCells = groupRows(totals).get("") ?? VITAL_METRICS.map((metric) => cellOf(metric, undefined));
    const priorCells = groupRows(prior).get("");
    const metrics: VitalSummary[] = totalCells.map((cell) => ({
        ...cell,
        previous_p75: priorCells?.find((p) => p.metric === cell.metric)?.p75 ?? null,
    }));

    const deviceGroups = groupRows(devices);
    const deviceRows = DEVICES.filter((key) => deviceGroups.has(key)).map((key) => {
        const cells = deviceGroups.get(key)!;
        return { key, views: viewsOf(cells), metrics: cells };
    });

    const typeGroups = groupRows(pageTypes);
    const typeRows = PAGE_TYPES.filter((key) => typeGroups.has(key))
        .map((key) => {
            const cells = typeGroups.get(key)!;
            return { key, views: viewsOf(cells), metrics: cells };
        })
        .sort((a, b) => b.views - a.views);

    const pageRows: VitalPageRow[] = [...groupRows(pages)]
        .map(([path, cells]) => ({
            key: path,
            path,
            page_type: pageTypeOf(path),
            views: viewsOf(cells),
            poor_share: corePoorShare(cells),
            metrics: cells,
        }))
        .filter(
            (row) => row.metrics.filter((c) => CORE.includes(c.metric)).reduce((s, c) => s + c.samples, 0) >= MIN_PAGE_SAMPLES,
        )
        .sort((a, b) => b.poor_share - a.poor_share || b.views - a.views || a.path.localeCompare(b.path))
        .slice(0, WORST_PAGES);

    const at = rolled.rows[0]?.at;
    return {
        metrics,
        devices: deviceRows,
        page_types: typeRows,
        pages: pageRows,
        intervals: points,
        thresholds: VITAL_METRICS.map((metric) => VITAL_THRESHOLDS[metric]),
        exact,
        has_data: metrics.some((metric) => metric.samples > 0),
        rolled_up_at: at ? DateTime.fromJSDate(new Date(at)).toUTC().toISO() : null,
        sample_rate: sampleRate,
    };
}

export interface FleetVitalsRow {
    tenant_id: number;
    /** Page views measured over the window (largest sample count among the Core Web Vitals). */
    views: number;
    metrics: Array<{ metric: VitalMetric; p75: number | null; rating: VitalRating | null; previous_p75: number | null }>;
}

/**
 * The console fleet column: per shop, the Core Web Vitals p75 over the last `days` Tehran days
 * against the `days` before (week over week by default), from the daily rollup (sample-weighted,
 * approximate). One grouped query over `postgres_admin`; shops with no samples are absent.
 */
export async function computeFleetVitals(client: Client, days: number, now: Date = new Date()): Promise<FleetVitalsRow[]> {
    const today = DateTime.fromJSDate(now, { zone: AUDIENCE_TZ }).startOf("day");
    const current: DayRange = { from: today.minus({ days: days - 1 }).toISODate()!, to: today.toISODate()! };
    const previous = previousRange(current);
    const result = await client.rawQuery<{
        rows: Array<{
            tenant_id: string | number;
            metric: VitalMetric;
            period: "current" | "previous";
            samples: string;
            p75: string | null;
        }>;
    }>(
        `SELECT tenant_id, metric,
                CASE WHEN day >= :currentFrom THEN 'current' ELSE 'previous' END AS period,
                SUM(samples) AS samples,
                SUM(p75 * samples) / NULLIF(SUM(samples), 0) AS p75
         FROM analytics_vitals_daily
         WHERE dimension = 'total' AND key = '' AND metric IN ('LCP', 'INP', 'CLS')
           AND day BETWEEN :previousFrom AND :currentTo
         GROUP BY 1, 2, 3`,
        { currentFrom: current.from, currentTo: current.to, previousFrom: previous.from },
    );
    const byTenant = new Map<number, FleetVitalsRow>();
    for (const row of result.rows) {
        const id = Number(row.tenant_id);
        if (!byTenant.has(id)) {
            byTenant.set(id, {
                tenant_id: id,
                views: 0,
                metrics: CORE.map((metric) => ({ metric, p75: null, rating: null, previous_p75: null })),
            });
        }
        const entry = byTenant.get(id)!;
        const cell = entry.metrics.find((m) => m.metric === row.metric)!;
        const p75 = row.p75 === null ? null : roundVital(row.metric, Number(row.p75));
        if (row.period === "current") {
            cell.p75 = p75;
            cell.rating = p75 === null ? null : rateVital(row.metric, p75);
            entry.views = Math.max(entry.views, n(row.samples));
        } else {
            cell.previous_p75 = p75;
        }
    }
    return [...byTenant.values()].filter((row) => row.views > 0).sort((a, b) => a.tenant_id - b.tenant_id);
}
