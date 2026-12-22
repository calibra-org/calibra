import { parseBrandColor, toCss, toHex } from "#/lib/tenant/branding";
import { type BrandReport, brandReport, BAZAAR_FONT_PAIRINGS, BAZAAR_RADII } from "#/templates/bazaar/lib/tokens";

/**
 * The theme panel's pure helpers (tested): what a swatch, a preset card and the contrast note show.
 * Every colour shown is what the shop will actually RENDER (the engine's derived accent), not the
 * raw input, so the merchant never picks a colour that silently looks different on the shop.
 */

/** A colour the panel can paint (any accepted notation → CSS `oklch()`), or `null`. */
export function cssColor(color: string): string | null {
    const parsed = parseBrandColor(color);
    return parsed ? toCss(parsed) : null;
}

/** Normalizes colours for comparison (`#ABCDEF` = `#abcdef`, spacing in `oklch(…)`). */
export function sameColor(a: string, b: string): boolean {
    const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
    return norm(a) === norm(b);
}

/** Whether the theme's brand colour is one of the vetted swatches (else the "custom" control is active). */
export function isSwatch(color: string, swatches: readonly string[]): boolean {
    return swatches.some((swatch) => sameColor(swatch, color));
}

/** The value a native `<input type="color">` can show for a brand colour (`#rrggbb`). */
export function hexFor(color: string): string {
    if (/^#[0-9a-f]{6}$/i.test(color.trim())) return color.trim().toLowerCase();
    const parsed = parseBrandColor(color);
    if (!parsed) return "#000000";
    return toHex(parsed);
}

/** The contrast feedback under the brand colour: a message key and its parameters. */
export interface ContrastNote {
    key: "contrastOk" | "contrastAdjusted" | "contrastInk";
    ratio: string;
    accent: string;
    ink: string;
    /** Text on the accent fill (white or ink, as the shop will render it). */
    onAccent: string;
}

/**
 * Explains what the engine did with a brand colour: kept as is (AA already), darkened / lightened
 * for readable button text, or paired with dark text (very light colours).
 */
export function contrastNote(color: string, neutral: string): ContrastNote {
    const report: BrandReport = brandReport(color, neutral);
    let key: ContrastNote["key"] = "contrastOk";
    if (report.foreground === "ink") key = "contrastInk";
    else if (report.adjusted) key = "contrastAdjusted";
    return {
        key,
        ratio: report.ratio.toFixed(1),
        accent: toCss(report.accent),
        ink: toCss(report.ink),
        onAccent: toCss(report.onAccent),
    };
}

/** The radius a corner-style preview card uses (the template's `card` token for that style). */
export function cornerRadius(style: string): string {
    return (BAZAAR_RADII as Record<string, Record<string, string>>)[style]?.card ?? BAZAAR_RADII.soft.card!;
}

/** The CSS font stacks of a pairing, for samples rendered in their own type (the editor root loads every family). */
export function pairingFonts(key: string): { heading: string; body: string } {
    const pairing = BAZAAR_FONT_PAIRINGS[key] ?? BAZAAR_FONT_PAIRINGS.vazirmatn!;
    return { heading: `var(${pairing.heading}), sans-serif`, body: `var(${pairing.body}), sans-serif` };
}
