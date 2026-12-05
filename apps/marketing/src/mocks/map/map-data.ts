import { mapCustomers, mapIncoming, order1048Total, provinceNames, provinceOrders } from "#/mocks/demo-shop";

/**
 * Chapter 4's numbers, derived once from the demo's `provinceOrders` (every order «دانه و دم» has
 * taken, by province): the heat band of each province, the order in which they fill, the legend,
 * the side list and the KPI tiles. The geometry is not here: the province paths are fetched by the
 * map island (`map-canvas.tsx`), and only Tehran's centroid is read at build time to place the pin.
 */

/** How many steps the map's sequential ramp has (`--chart-seq-1…5`). */
export const RAMP_STEPS = 5;

/** The R-7 quantile (`d3.quantile`, linear interpolation) of an ascending list. */
function quantile(sorted: readonly number[], p: number): number {
    const h = (sorted.length - 1) * p;
    const low = Math.floor(h);
    const lower = sorted[low] ?? 0;
    return lower + ((sorted[low + 1] ?? lower) - lower) * (h - low);
}

export interface HeatBand {
    from: number;
    to: number;
    /** The ramp step, 1 (lightest) to {@link RAMP_STEPS}. */
    step: number;
}

/**
 * The admin's quantile heat scale for a count metric (`views/analytics/map/heatmap-scale.ts`
 * `buildHeatmapScale`, without d3): cut points at the quantiles of the non-zero values, rounded up
 * and de-duplicated, contiguous integer bands, each band's colour spread across the ramp.
 */
export function heatScale(values: readonly number[]): { bands: HeatBand[]; stepFor: (value: number) => number } {
    const nonZero = values.filter((value) => value > 0).sort((a, b) => a - b);
    if (nonZero.length === 0) return { bands: [], stepFor: () => 0 };
    const min = nonZero[0] ?? 0;
    const max = nonZero.at(-1) ?? 0;
    const cuts = [
        ...new Set(Array.from({ length: RAMP_STEPS - 1 }, (_, i) => Math.ceil(quantile(nonZero, (i + 1) / RAMP_STEPS)))),
    ]
        .filter((cut) => cut > min && cut <= max)
        .sort((a, b) => a - b);
    const count = cuts.length + 1;
    const stepAt = (index: number) => (count === 1 ? RAMP_STEPS : Math.round((index * (RAMP_STEPS - 1)) / (count - 1)) + 1);
    const bands = Array.from({ length: count }, (_, index) => {
        const from = index === 0 ? min : (cuts[index - 1] ?? min);
        const upper = index === count - 1 ? max : (cuts[index] ?? max);
        return { from, to: index < count - 1 ? Math.max(from, upper - 1) : upper, step: stepAt(index) };
    });
    return {
        bands,
        stepFor: (value) => (value <= 0 ? 0 : stepAt(cuts.filter((cut) => value >= cut).length)),
    };
}

const entries = Object.entries(provinceOrders);
const scale = heatScale(entries.map(([, row]) => row.orders));

/** The legend's bands, lowest first. */
export const heatBands = scale.bands;

/**
 * Each province with orders: its ramp step and its fill rank (0 = fills first). The script fills
 * the smallest counts first and Tehran last, 25 ms apart (craft §2.6 ۴٫۰).
 */
export const provinceFills: Readonly<Record<string, { step: number; rank: number }>> = Object.fromEntries(
    [...entries]
        .sort(([codeA, a], [codeB, b]) => a.orders - b.orders || codeA.localeCompare(codeB))
        .map(([code, row], rank) => [code, { step: scale.stepFor(row.orders), rank }]),
);

/** How many provinces have orders (the rest stay `--map-zero`). */
export const activeProvinces = entries.length;

/** The side list: the five provinces with the most orders, best first, with each bar's share of the top. */
export const topProvinces = [...entries]
    .sort(([, a], [, b]) => b.orders - a.orders)
    .slice(0, 5)
    .map(([code, row], _, all) => ({
        code,
        name: provinceNames[code] ?? code,
        orders: row.orders,
        share: row.orders / (all[0]?.[1].orders ?? 1),
    }));

const totalOrders = entries.reduce((sum, [, row]) => sum + row.orders, 0);
const totalRevenue = entries.reduce((sum, [, row]) => sum + row.revenue, 0);

/** The KPI tiles before and after order #1048 lands in Tehran. */
export const mapTotals = {
    orders: { before: totalOrders - 1, after: totalOrders },
    revenue: { before: totalRevenue - order1048Total, after: totalRevenue },
    customers: mapCustomers,
} as const;

/** Tehran's row in the side list before and after #1048. */
export const incomingProvince = {
    code: mapIncoming.code,
    before: mapIncoming.ordersBefore,
    after: provinceOrders[mapIncoming.code]?.orders ?? 0,
} as const;
