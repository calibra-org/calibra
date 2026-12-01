import type { InfraLevel, InfraThreshold, VitalThreshold } from "#/lib/types";

/**
 * Pure helpers for the console's real-user speed views (shop detail → Speed, the Shops table's
 * speed column). A Web Vitals rating maps onto the console's severity vocabulary — good → ok,
 * needs improvement → warning, poor → critical — so the same shapes, tokens and chart bands that
 * grade the infrastructure figures grade speed too.
 */

export type VitalMetric = "LCP" | "INP" | "CLS" | "FCP" | "TTFB";
export type VitalRating = "good" | "ni" | "poor";

export const CORE_VITALS: VitalMetric[] = ["LCP", "INP", "CLS"];
export const ALL_VITALS: VitalMetric[] = ["LCP", "INP", "CLS", "FCP", "TTFB"];

export const RATING_LEVEL: Record<VitalRating, InfraLevel> = { good: "ok", ni: "warning", poor: "critical" };

/** A rating as a console level (`unknown` without samples). */
export function levelOfRating(rating: string | null | undefined): InfraLevel {
    if (rating === "good" || rating === "ni" || rating === "poor") return RATING_LEVEL[rating];
    return "unknown";
}

/**
 * A metric's good / poor bands as a console chart band (`warning` at the good bound, `critical` at
 * the poor bound), so `InfraChart` draws and colours them like any other graded series.
 */
export function vitalBand(threshold: VitalThreshold | undefined): InfraThreshold | undefined {
    if (!threshold) return undefined;
    return { key: `vitals.${threshold.metric}`, direction: "above", warning: threshold.good, critical: threshold.poor };
}

/** Week-over-week change of a lower-is-better p75, in percent (`null` without both values). */
export function vitalChangePct(current: number | null, previous: number | null): number | null {
    if (current === null || previous === null || previous <= 0) return null;
    return Math.round(((current - previous) / previous) * 100);
}

/** Share (`0..1`) of a cell's measurements in each rating. */
export function ratingSplit(cell: { samples: number; good: number; ni: number; poor: number }): Record<VitalRating, number> {
    if (cell.samples <= 0) return { good: 0, ni: 0, poor: 0 };
    return { good: cell.good / cell.samples, ni: cell.ni / cell.samples, poor: cell.poor / cell.samples };
}
