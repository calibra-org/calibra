/**
 * Pure Web Vitals rules shared by ingest, rollup and reports: the metric set, Google's published
 * good / poor thresholds (the same ones `web-vitals` rates with), the page-type classifier and the
 * sampling rule. No database, no clock: everything here is unit-tested directly.
 */

/** The metrics collected, in the order every report lists them (Core Web Vitals first). */
export const VITAL_METRICS = ["LCP", "INP", "CLS", "FCP", "TTFB"] as const;
export type VitalMetric = (typeof VITAL_METRICS)[number];

/** Stored rating: `ni` is "needs improvement". */
export type VitalRating = "good" | "ni" | "poor";

export interface VitalThreshold {
    metric: VitalMetric;
    /** At or below this the value is good. */
    good: number;
    /** Above this the value is poor. */
    poor: number;
    unit: "ms" | "score";
}

/** web.dev thresholds (checked against `web-vitals` 6.2.3: `LCPThresholds`, `INPThresholds`, …). */
export const VITAL_THRESHOLDS: Record<VitalMetric, VitalThreshold> = {
    LCP: { metric: "LCP", good: 2500, poor: 4000, unit: "ms" },
    INP: { metric: "INP", good: 200, poor: 500, unit: "ms" },
    CLS: { metric: "CLS", good: 0.1, poor: 0.25, unit: "score" },
    FCP: { metric: "FCP", good: 1800, poor: 3000, unit: "ms" },
    TTFB: { metric: "TTFB", good: 800, poor: 1800, unit: "ms" },
};

/** Upper bound accepted per metric: anything above is a broken measurement, not a slow page. */
export const VITAL_MAX: Record<VitalMetric, number> = { LCP: 120_000, INP: 60_000, CLS: 50, FCP: 120_000, TTFB: 120_000 };

/** The rating of a value, re-derived on the server (the client's own rating is never trusted). */
export function rateVital(metric: VitalMetric, value: number): VitalRating {
    const threshold = VITAL_THRESHOLDS[metric];
    if (value <= threshold.good) return "good";
    if (value <= threshold.poor) return "ni";
    return "poor";
}

/** Page families the Speed views group by. */
export const PAGE_TYPES = ["home", "product", "listing", "search", "cart", "checkout", "account", "other"] as const;
export type PageType = (typeof PAGE_TYPES)[number];

/**
 * The page family of a normalized storefront path (see `normalizePath`: no query, `/en` folded,
 * numeric segments as `:id`). Same routes in both templates.
 */
export function pageTypeOf(path: string): PageType {
    if (path === "/") return "home";
    const first = path.split("/")[1] ?? "";
    switch (first) {
        case "product":
            return "product";
        case "products":
        case "category":
        case "categories":
        case "collections":
        case "deals":
        case "brands":
            return "listing";
        case "search":
            return "search";
        case "cart":
            return "cart";
        case "checkout":
            return "checkout";
        case "account":
        case "login":
            return "account";
        default:
            return "other";
    }
}

/** Below this many pageviews a day a shop keeps every vitals sample; above it, one in four. */
export const FULL_SAMPLING_MAX_PAGEVIEWS = 10_000;
export const REDUCED_SAMPLE_RATE = 0.25;

/** The sampling rate for a shop that served `pageviews` pageviews on its busiest recent day. */
export function vitalsSampleRate(pageviews: number): number {
    return pageviews < FULL_SAMPLING_MAX_PAGEVIEWS ? 1 : REDUCED_SAMPLE_RATE;
}

/**
 * Whether a page view's samples are kept, from a uniform 32-bit draw (a hash of the visitor and the
 * day, so all of one visitor's views that day are in or out together and the rate holds per day).
 */
export function keepSample(draw: number, rate: number): boolean {
    if (rate >= 1) return true;
    return draw / 0x1_0000_0000 < rate;
}
