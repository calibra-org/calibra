/**
 * WCAG text-colour helper for map labels: `contrastTextColor(bg, inks)` picks whichever of the two
 * theme inks (`useMapPalette().inks`, the page's text and card colours) reads better on a fill.
 */

function srgbToLinear(channel: number): number {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function parseHex(hex: string): { r: number; g: number; b: number } | null {
    if (!hex.startsWith("#")) return null;
    let h = hex.slice(1);
    if (h.length === 3) {
        h = h
            .split("")
            .map((c) => c + c)
            .join("");
    }
    if (h.length !== 6) return null;
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return { r, g, b };
}

/** WCAG relative luminance (0–1). */
export function relativeLuminance(hex: string): number {
    const parsed = parseHex(hex);
    if (!parsed) return 1;
    return 0.2126 * srgbToLinear(parsed.r) + 0.7152 * srgbToLinear(parsed.g) + 0.0722 * srgbToLinear(parsed.b);
}

const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** Returns whichever of the two inks has the higher WCAG contrast ratio against the background. */
export function contrastTextColor(bg: string, inks: readonly [string, string]): string {
    const l = relativeLuminance(bg);
    const [first, second] = inks;
    return ratio(l, relativeLuminance(first)) >= ratio(l, relativeLuminance(second)) ? first : second;
}
