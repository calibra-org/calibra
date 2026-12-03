import type { ReportCouponsStats, ReportSalesStats } from "#/lib/queries/analytics";

import type { SeriesPoint } from "../components/report-series-chart";

type SalesIntervalKey = keyof ReportSalesStats["intervals"][number];
type CouponsIntervalKey = keyof ReportCouponsStats["intervals"][number];

interface IntervalStats<K extends string> {
    intervals: ReadonlyArray<Partial<Record<K, unknown>> & { date: string; date_end?: string }>;
    comparison?: { intervals: ReadonlyArray<Partial<Record<K, unknown>>> } | null;
}

/** Shared empty series so an unloaded report hands the chart the same array on every render. */
const EMPTY_SERIES: SeriesPoint[] = [];

/**
 * Projections memoised per stats payload (React Query keeps the payload's identity until the data
 * actually changes) and per metric. Report views call the projections inline in render; without
 * this every render — a URL-state update, an `isFetching` flip — handed recharts a fresh array, so
 * it recomputed every point, tick and scale (and restarted its animation) for unchanged data. The
 * `WeakMap` lets a payload's projections be collected together with the payload.
 */
const seriesCache = new WeakMap<object, Map<string, SeriesPoint[]>>();

function projectSeries<K extends string>(stats: IntervalStats<K> | undefined, metric: K): SeriesPoint[] {
    if (stats === undefined) return EMPTY_SERIES;
    let byMetric = seriesCache.get(stats);
    if (byMetric === undefined) {
        byMetric = new Map();
        seriesCache.set(stats, byMetric);
    }
    const cached = byMetric.get(metric);
    if (cached !== undefined) return cached;
    const compare = stats.comparison?.intervals ?? [];
    const series = stats.intervals.map((point, index) => ({
        date: point.date,
        dateEnd: point.date_end,
        value: Number(point[metric] ?? 0),
        compare: compare[index] === undefined ? undefined : Number(compare[index]![metric] ?? 0),
    }));
    byMetric.set(metric, series);
    return series;
}

/** Project a sales-stats interval series onto one metric, merging the comparison window by index. */
export function salesSeries(stats: ReportSalesStats | undefined, metric: SalesIntervalKey): SeriesPoint[] {
    return projectSeries(stats as IntervalStats<SalesIntervalKey> | undefined, metric);
}

/** Project a coupons-stats interval series onto one metric, merging the comparison window by index. */
export function couponsSeries(stats: ReportCouponsStats | undefined, metric: CouponsIntervalKey): SeriesPoint[] {
    return projectSeries(stats as IntervalStats<CouponsIntervalKey> | undefined, metric);
}
