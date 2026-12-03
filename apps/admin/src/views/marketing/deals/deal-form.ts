/**
 * Pure helpers for the deal record sheet (`docs/detail-pages.md` §4.A, «Deal»): the discount entered
 * as a percent, and how long ago an ended deal finished.
 */

/** How the deal's discount is entered: the deal price itself, or a percent off the regular price. */
export type DealDiscountMode = "price" | "percent";

/**
 * The deal price for `percent` off `regular` (minor units), rounded to a whole toman (10 rials) so
 * the storefront never shows a fraction. `null` when either side is missing or the percent is not
 * strictly between 0 and 100.
 */
export function priceFromPercent(regular: number | null, percent: number | null): number | null {
    if (regular === null || percent === null || !(percent > 0 && percent < 100)) return null;
    return Math.round((regular * (100 - percent)) / 100 / 10) * 10;
}

/** Whole days since `endsAt` (at least 1 once it has passed), or `null` while it has not ended. */
export function daysSinceEnd(endsAt: string, now: number = Date.now()): number | null {
    const end = new Date(endsAt).getTime();
    if (Number.isNaN(end) || end > now) return null;
    return Math.max(1, Math.floor((now - end) / 86_400_000));
}

/** Sold against the cap as a 0–100 bar width; `null` for an uncapped deal. */
export function capProgress(sold: number, cap: number | null): number | null {
    if (cap === null || cap <= 0) return null;
    return Math.min(100, Math.round((sold / cap) * 100));
}
