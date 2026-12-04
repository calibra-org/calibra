import type { RecsMaturity, RecsWidgetRow } from "#/lib/queries/recommendations";

import type { SeriesPoint } from "../components/report-series-chart";

/**
 * Pure rules of Analytics → Recommendations (`docs/recommendations-reference.md`, D20). Rates arrive as
 * fractions and leave in percent units for `formatPercent`; nothing here computes a gain.
 */

/** A fraction (0.12) as percent units (12), `null` stays `null`. */
export function percentOf(value: number | null | undefined): number | null {
    return value === null || value === undefined ? null : value * 100;
}

/** Every day of the window, in order, with the series' value (0 for a day without rows). */
export function fillDaily<T extends { day: string }>(
    range: { from: string; to: string },
    rows: readonly T[],
    value: (row: T) => number,
): SeriesPoint[] {
    const byDay = new Map(rows.map((row) => [row.day, value(row)]));
    const out: SeriesPoint[] = [];
    const end = Date.parse(`${range.to}T00:00:00Z`);
    for (let at = Date.parse(`${range.from}T00:00:00Z`); at <= end && out.length < 400; at += 86_400_000) {
        const day = new Date(at).toISOString().slice(0, 10);
        out.push({ date: day, value: byDay.get(day) ?? 0 });
    }
    return out;
}

/** The widget table's rows, busiest first (ties in the API's widget order). */
export function sortWidgets(rows: readonly RecsWidgetRow[]): RecsWidgetRow[] {
    return [...rows].sort((a, b) => b.impressions - a.impressions);
}

/** What the data-maturity card says, as message keys and their numbers. */
export type MaturityLine =
    | { key: "unknown" }
    | { key: "tier"; tier: number }
    | { key: "nextViews"; tier: number; count: number; sellable: number }
    | { key: "top" }
    | { key: "bestSellersReady" }
    | { key: "bestSellersNeed"; orders: number; items: number };

export function maturityLines(maturity: RecsMaturity | undefined): MaturityLine[] {
    if (!maturity || maturity.tier === null) return [{ key: "unknown" }];
    const lines: MaturityLine[] = [{ key: "tier", tier: maturity.tier }];
    if (maturity.next_tier) {
        lines.push({
            key: "nextViews",
            tier: maturity.next_tier.tier,
            count: maturity.next_tier.views_needed,
            sellable: maturity.next_tier.sellable_needed,
        });
    } else {
        lines.push({ key: "top" });
    }
    const { orders_needed: orders, items_needed: items } = maturity.best_sellers;
    lines.push(orders === 0 && items === 0 ? { key: "bestSellersReady" } : { key: "bestSellersNeed", orders, items });
    return lines;
}
