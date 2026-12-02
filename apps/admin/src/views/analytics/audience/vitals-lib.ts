import type { ComponentType, SVGProps } from "react";

import { CheckCircle2, TriangleAlert, XCircle } from "#/icons";

/**
 * Pure helpers + fixed encodings for the Audience Speed card (real-user Web Vitals). Ratings use
 * the dataviz status palette (`--chart-vital-*`: good / needs-improvement / poor), always paired
 * with an icon and a word, never colour alone.
 */

export type VitalMetric = "LCP" | "INP" | "CLS" | "FCP" | "TTFB";
export type VitalRating = "good" | "ni" | "poor";

/** Card order: the three Core Web Vitals first, then the two loading diagnostics. */
export const CORE_VITALS: VitalMetric[] = ["LCP", "INP", "CLS"];
export const ALL_VITALS: VitalMetric[] = ["LCP", "INP", "CLS", "FCP", "TTFB"];

export const RATING_ORDER: VitalRating[] = ["good", "ni", "poor"];

export const RATING_COLOR: Record<VitalRating, string> = {
    good: "hsl(var(--chart-vital-good))",
    ni: "hsl(var(--chart-vital-ni))",
    poor: "hsl(var(--chart-vital-poor))",
};

export const RATING_ICON: Record<VitalRating, ComponentType<SVGProps<SVGSVGElement>>> = {
    good: CheckCircle2,
    ni: TriangleAlert,
    poor: XCircle,
};

/** A value in the unit the card prints it in: seconds (2 decimals) from 1 s up, else whole milliseconds; CLS as a score. */
export type VitalDisplay = { unit: "s" | "ms" | "score"; value: number };

export function vitalDisplay(metric: VitalMetric, value: number): VitalDisplay {
    if (metric === "CLS") return { unit: "score", value: Math.round(value * 100) / 100 };
    if (value >= 1000) return { unit: "s", value: Math.round(value / 10) / 100 };
    return { unit: "ms", value: Math.round(value) };
}

/**
 * An axis tick: one unit for the whole axis (seconds once the axis reaches a second), so 0 and
 * 4.6 s never read as "0 ms" and "4.60 s" on the same scale.
 */
export function axisDisplay(metric: VitalMetric, value: number, ceiling: number): VitalDisplay {
    if (metric === "CLS") return { unit: "score", value: Math.round(value * 100) / 100 };
    if (ceiling >= 1000) return { unit: "s", value: Math.round(value / 10) / 100 };
    return { unit: "ms", value: Math.round(value) };
}

/** Fraction digits to print a display value with. */
export function displayDigits(display: VitalDisplay): number {
    return display.unit === "ms" ? 0 : 2;
}

/** Rating counts as rounded shares that add up to 100 (largest remainder); all zero without samples. */
export function ratingShares(cell: { good: number; ni: number; poor: number }): Record<VitalRating, number> {
    const values = [cell.good, cell.ni, cell.poor];
    const total = values.reduce((sum, value) => sum + value, 0);
    if (total <= 0) return { good: 0, ni: 0, poor: 0 };
    const exact = values.map((value) => (value / total) * 100);
    const floors = exact.map(Math.floor);
    let remaining = 100 - floors.reduce((sum, value) => sum + value, 0);
    const order = exact.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest);
    for (const { index } of order) {
        if (remaining <= 0) break;
        floors[index] = floors[index]! + 1;
        remaining -= 1;
    }
    return { good: floors[0]!, ni: floors[1]!, poor: floors[2]! };
}

/**
 * Change against the previous window, in percent of the previous p75. Every metric is
 * lower-is-better, so a negative change is an improvement. `undefined` without both values or
 * when the previous p75 was 0.
 */
export function vitalChange(current: number | null, previous: number | null): { percent: number; better: boolean } | undefined {
    if (current === null || previous === null || previous <= 0) return undefined;
    const percent = Math.round(((current - previous) / previous) * 1000) / 10;
    return { percent, better: percent < 0 };
}

/** The Y-axis ceiling for a trend: the larger of the highest point and a bit above the poor line, so both bands show. */
export function trendCeiling(values: Array<number | null>, poor: number): number {
    const max = Math.max(0, ...values.filter((v): v is number => v !== null));
    return Math.max(max * 1.1, poor * 1.15);
}

/** The rating of a value against a metric's bands (inclusive good bound, exclusive poor bound). */
export function rateAgainst(value: number, threshold: { good: number; poor: number }): VitalRating {
    if (value <= threshold.good) return "good";
    if (value <= threshold.poor) return "ni";
    return "poor";
}
