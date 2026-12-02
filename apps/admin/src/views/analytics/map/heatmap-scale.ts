import { type ScaleQuantile, scaleQuantile } from "d3-scale";

/**
 * The choropleth reads one brand sequential ramp (spec §2.6, `--chart-seq-1…5`, resolved by
 * `useMapPalette`) for every metric, partitioned via `scaleQuantile` so heavy-tailed order
 * distributions still read cleanly (Tehran absorbs ~30% of any dataset; equal-interval bins would
 * collapse 30 of 31 provinces into the lightest stop). The metric toggle and the legend say which
 * metric is shown; a hue per metric only added noise. Zero is a distinct neutral category so
 * absent-data regions never collide with the ramp's floor.
 */

export type HeatmapMetric = "orders" | "revenue" | "customers";

/** The colours a scale paints with: the ramp (low → high) and the no-data fill. */
export interface HeatmapColors {
    ramp: readonly string[];
    zero: string;
}

export interface HeatmapScale {
    fillFor: (value: number) => string;
    bands: ReadonlyArray<{ from: number; to: number; color: string }>;
}

interface MetricSource {
    ordersCount: number;
    revenueMinor: number;
    customersCount: number;
}

/**
 * Pick the active metric's numeric value off a row. Three-branch decision table lives here so
 * the views can keep using a single 2-level ternary at the format edge (`revenue → money, else
 * → number`) instead of nesting selectors against the metric union.
 */
export function metricValue(row: MetricSource, metric: HeatmapMetric): number {
    if (metric === "revenue") return row.revenueMinor;
    if (metric === "customers") return row.customersCount;
    return row.ordersCount;
}

const EMPTY_BANDS: ReadonlyArray<{ from: number; to: number; color: string }> = [];

/**
 * Build a quantile scale over the non-zero values. Returns a constant zero-paint when no
 * non-zero values exist — the caller renders the legend as "no orders" in that case.
 *
 * Quantile cuts are de-duplicated (and rounded up to whole numbers for the count metrics), so a
 * small or tied dataset collapses to fewer bands instead of degenerate repeats like `1 – 1` three
 * times. Count bands are contiguous and non-overlapping (`1`, `2 – 4`, `5 – 9`); band colours are
 * spread across the palette so the ramp keeps its full contrast even with only two or three bands.
 */
export function buildHeatmapScale(
    values: ReadonlyArray<number>,
    metric: HeatmapMetric,
    { ramp: palette, zero: zeroColor }: HeatmapColors,
): HeatmapScale {
    const nonZero = values.filter((v) => v > 0);
    if (nonZero.length === 0) {
        return {
            fillFor: () => zeroColor,
            bands: EMPTY_BANDS,
        };
    }
    const integer = metric !== "revenue";
    const min = Math.min(...nonZero);
    const max = Math.max(...nonZero);
    const quantiles: ScaleQuantile<string> = scaleQuantile<string>().domain(nonZero).range(palette);
    const cuts = [...new Set(quantiles.quantiles().map((cut) => (integer ? Math.ceil(cut) : cut)))]
        .filter((cut) => cut > min && cut <= max)
        .sort((a, b) => a - b);
    const count = cuts.length + 1;
    const colorAt = (index: number) =>
        palette[count === 1 ? palette.length - 1 : Math.round((index * (palette.length - 1)) / (count - 1))] ?? zeroColor;
    const bands = Array.from({ length: count }, (_, index) => {
        const from = index === 0 ? min : (cuts[index - 1] ?? min);
        const upper = index === count - 1 ? max : (cuts[index] ?? max);
        const to = integer && index < count - 1 ? Math.max(from, upper - 1) : upper;
        return { from, to, color: colorAt(index) };
    });
    return {
        fillFor: (value) => {
            if (value <= 0) return zeroColor;
            const index = cuts.filter((cut) => value >= cut).length;
            return colorAt(index);
        },
        bands,
    };
}
