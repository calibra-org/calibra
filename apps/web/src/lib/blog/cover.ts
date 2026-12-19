/** The widest a post cover is shown: a panorama beyond 21:9 is cropped to it. */
const MAX_RATIO = 21 / 9;
/** The narrowest: anything taller than 16:9 (a product shot, a portrait) is cropped to it. */
const MIN_RATIO = 16 / 9;

/** A post cover's shown aspect ratio: its own between 16:9 and 21:9, clamped outside that band (16:9 without a size). */
export function coverRatio(width: number | null | undefined, height: number | null | undefined): number {
    if (!width || !height || width <= 0 || height <= 0) return MIN_RATIO;
    return Math.min(MAX_RATIO, Math.max(MIN_RATIO, width / height));
}
