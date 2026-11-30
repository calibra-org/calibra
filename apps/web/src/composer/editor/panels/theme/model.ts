import { parseBrandColor, toCss } from "#/lib/tenant/branding";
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
    const rad = (parsed.h * Math.PI) / 180;
    const a = parsed.c * Math.cos(rad);
    const b = parsed.c * Math.sin(rad);
    const l_ = (parsed.l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m_ = (parsed.l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s_ = (parsed.l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const linear = [
        4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
        -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
        -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
    ];
    return `#${linear
        .map((v) => {
            const clipped = Math.min(1, Math.max(0, v));
            const encoded = clipped <= 0.0031308 ? clipped * 12.92 : 1.055 * clipped ** (1 / 2.4) - 0.055;
            return Math.round(encoded * 255)
                .toString(16)
                .padStart(2, "0");
        })
        .join("")}`;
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
