/**
 * Ink for marks drawn on a colour swatch (the selected checkmark). The swatch colour is merchant
 * data, so the ink is chosen per colour by WCAG contrast instead of a fixed white or a blend mode
 * (`mix-blend-difference` turns a mid blue into a muddy olive that is barely visible). Pure.
 */

/** The two candidate inks: near-black and white. */
const DARK_INK = "#111418";
const LIGHT_INK = "#ffffff";

/**
 * Below this contrast the chosen ink also gets a halo in the other ink. WCAG 1.4.11 asks 3:1 for
 * graphical objects; a 3px stroke on a 32px circle is small, so the text-level 4.5:1 is the bar.
 */
export const HALO_BELOW_CONTRAST = 4.5;

/** sRGB channels 0–255 of a `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa` or `rgb()/rgba()` colour; `null` otherwise. */
export function parseSwatchColor(color: string): [number, number, number] | null {
    const value = color.trim().toLowerCase();
    const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value);
    if (hex) {
        const digits = hex[1]!;
        const full = digits.length <= 4 ? Array.from(digits.slice(0, 3), (d) => d + d).join("") : digits.slice(0, 6);
        return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
    }
    const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(value);
    if (rgb) {
        const channels = [rgb[1], rgb[2], rgb[3]].map((n) => Math.min(255, Number(n)));
        return channels as [number, number, number];
    }
    return null;
}

/** WCAG relative luminance (0 black … 1 white) of sRGB channels. */
export function relativeLuminance([r, g, b]: readonly [number, number, number]): number {
    const linear = (channel: number) => {
        const c = channel / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio (1…21) between two luminances. */
export function contrastRatio(a: number, b: number): number {
    const [hi, lo] = a >= b ? [a, b] : [b, a];
    return (hi + 0.05) / (lo + 0.05);
}

/**
 * The checkmark ink for a swatch: whichever of near-black / white contrasts more with it, plus a
 * thin halo in the other ink when even the better one stays under {@link HALO_BELOW_CONTRAST}
 * (mid-luminance colours, e.g. a medium blue or grey, top out around 4–5:1 against either ink).
 * An unparseable colour gets dark ink with a light halo, legible on anything.
 */
export function swatchInk(color: string | null | undefined): { ink: string; halo: string | null } {
    const rgb = color ? parseSwatchColor(color) : null;
    if (!rgb) return { ink: DARK_INK, halo: LIGHT_INK };
    const lum = relativeLuminance(rgb);
    const darkContrast = contrastRatio(lum, relativeLuminance([0x11, 0x14, 0x18]));
    const lightContrast = contrastRatio(lum, 1);
    const useLight = lightContrast >= darkContrast;
    const best = useLight ? lightContrast : darkContrast;
    return {
        ink: useLight ? LIGHT_INK : DARK_INK,
        halo: best < HALO_BELOW_CONTRAST ? (useLight ? DARK_INK : LIGHT_INK) : null,
    };
}
