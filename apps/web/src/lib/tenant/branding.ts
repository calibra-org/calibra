/** The palette shape `GET /storefront/tenant` returns (OKLCH strings). */
export interface BrandPalette {
    background: string;
    foreground: string;
    muted: string;
    mutedForeground: string;
    border: string;
    accent: string;
    accentForeground: string;
}

/** What the theme reads from a palette: the accent (a full tenant palette or a Composer brand colour). */
export type BrandAccent = Pick<BrandPalette, "accent"> & Partial<BrandPalette>;

/** An OKLCH colour with lightness in 0…1. */
export interface Oklch {
    l: number;
    c: number;
    h: number;
}

/**
 * The storefront's default accent (a deep, slightly violet blue) — used when a shop has no branding
 * or its accent is not readable OKLCH. Chosen to sit well on the cool-neutral ramp and to carry
 * white text at AA.
 */
export const DEFAULT_ACCENT: Oklch = { l: 0.52, c: 0.19, h: 264 };

/** WCAG AA for body text. Buttons, links, and badges all carry body-size text. */
export const AA = 4.5;

/** The target derivation aims for: AA plus a margin so CSS serialization rounding can never dip below. */
const TARGET = 4.6;

/** Parse an `oklch(L C H)` string (L as `%` or 0…1), or `null` for any other notation. */
export function parseOklch(color: string): Oklch | null {
    const match = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/i.exec(color.trim());
    if (!match) return null;
    const rawL = Number(match[1]);
    const l = match[2] === "%" ? rawL / 100 : rawL;
    const c = Number(match[3]);
    const h = Number(match[4]);
    if (![l, c, h].every(Number.isFinite) || l < 0 || l > 1) return null;
    return { l, c, h };
}

/** sRGB channel (0…1, gamma-encoded) → linear light. */
function linearize(channel: number): number {
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/**
 * Parse a `#rrggbb` colour into OKLCH (sRGB → linear → OKLab → OKLCH), or `null` for any other
 * notation. The Composer's custom brand colour comes from a native colour input, which speaks hex.
 */
export function parseHex(color: string): Oklch | null {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color.trim());
    if (!match) return null;
    const [r, g, b] = [match[1]!, match[2]!, match[3]!].map((hex) => linearize(Number.parseInt(hex, 16) / 255)) as [
        number,
        number,
        number,
    ];
    const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
    const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
    const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
    const c = Math.hypot(A, B);
    const h = c < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
    return { l: Math.min(1, Math.max(0, L)), c, h };
}

/** Parse a brand colour in either notation the theme accepts (`oklch(…)` or `#rrggbb`). */
export function parseBrandColor(color: string): Oklch | null {
    return parseOklch(color) ?? parseHex(color);
}

/** Extract the hue of an `oklch(L C H)` colour, or `null` for any other notation. */
export function oklchHue(color: string): number | null {
    return parseOklch(color)?.h ?? null;
}

/** Serialize an OKLCH colour as CSS. */
export function toCss({ l, c, h }: Oklch, alpha?: number): string {
    const body = `${(l * 100).toFixed(1)}% ${c.toFixed(3)} ${h.toFixed(1)}`;
    return alpha === undefined ? `oklch(${body})` : `oklch(${body} / ${alpha})`;
}

/** An OKLCH colour as linear sRGB (via OKLab), clipped to gamut. */
function linearRgb({ l, c, h }: Oklch): [number, number, number] {
    const rad = (h * Math.PI) / 180;
    const a = c * Math.cos(rad);
    const b = c * Math.sin(rad);
    const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = l - 0.0894841775 * a - 1.291485548 * b;
    const L = l_ ** 3;
    const M = m_ ** 3;
    const S = s_ ** 3;
    const clip = (v: number) => Math.min(1, Math.max(0, v));
    const r = clip(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S);
    const g = clip(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S);
    const bl = clip(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S);
    return [r, g, bl];
}

/** WCAG relative luminance of an OKLCH colour. */
export function luminance(color: Oklch): number {
    const [r, g, b] = linearRgb(color);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** An OKLCH colour as `#rrggbb`, for places that cannot read OKLCH (an icon file). */
export function toHex(color: Oklch): string {
    const channels = linearRgb(color).map((v) => {
        const encoded = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
        return Math.round(encoded * 255)
            .toString(16)
            .padStart(2, "0");
    });
    return `#${channels.join("")}`;
}

/** WCAG contrast ratio between two colours (1…21). */
export function contrast(x: Oklch, y: Oklch): number {
    const a = luminance(x);
    const b = luminance(y);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * Move a colour's lightness (keeping hue and chroma) toward `direction` until it reaches `target`
 * contrast against `against`. Returns the colour unchanged when it already passes, and the extreme
 * when no lightness reaches the target.
 */
export function fitLightness(color: Oklch, against: Oklch, direction: "darker" | "lighter", target = AA): Oklch {
    if (contrast(color, against) >= target) return color;
    let lo = direction === "darker" ? 0 : color.l;
    let hi = direction === "darker" ? color.l : 1;
    let best = { ...color, l: direction === "darker" ? 0 : 1 };
    for (let i = 0; i < 24; i += 1) {
        const mid = (lo + hi) / 2;
        const probe = { ...color, l: mid };
        if (contrast(probe, against) >= target) {
            best = probe;
            if (direction === "darker") lo = mid;
            else hi = mid;
        } else if (direction === "darker") hi = mid;
        else lo = mid;
    }
    return best;
}

const WHITE: Oklch = { l: 1, c: 0, h: 0 };
const INK: Oklch = { l: 0.2, c: 0.02, h: 264 };

/**
 * The neutral ramp flavour a theme picks: `tinted` (the default) carries a whisper of the brand hue,
 * `pure` is achromatic grey, `warm` uses a fixed warm hue at the same whisper of chroma.
 */
export type NeutralMode = "tinted" | "pure" | "warm";

/** The hue the `warm` ramp tints with (a soft sand). */
export const WARM_HUE = 70;

/**
 * The neutral ramp (light only — shops have no dark scheme), tinted very lightly with the brand hue
 * (or not at all / with a warm hue, per {@link NeutralMode}).
 */
export function neutrals(brandHue: number, mode: NeutralMode = "tinted"): Record<string, Oklch> {
    const hue = mode === "warm" ? WARM_HUE : brandHue;
    const k = mode === "pure" ? 0 : 1;
    return {
        background: { l: 0.982, c: 0.004 * k, h: hue },
        surface: { l: 1, c: 0, h: hue },
        muted: { l: 0.962, c: 0.007 * k, h: hue },
        raised: { l: 1, c: 0, h: hue },
        field: { l: 1, c: 0, h: hue },
        border: { l: 0.912, c: 0.008 * k, h: hue },
        "border-strong": { l: 0.84, c: 0.012 * k, h: hue },
        foreground: { l: 0.215, c: 0.02 * k, h: hue },
        "muted-foreground": { l: 0.475, c: 0.018 * k, h: hue },
    };
}

/** The accent family, derived from the shop accent with AA guaranteed. */
export interface AccentFamily {
    accent: Oklch;
    accentHover: Oklch;
    accentForeground: Oklch;
    accentInk: Oklch;
}

/**
 * Derive the accent family from the brand accent:
 * - `accent` (button/badge fill) keeps the brand hue and chroma; its lightness moves just enough
 *   that white (or ink, for very light brand colours) text on it reaches AA.
 * - `accentForeground` is whichever of white / ink reads better on that fill.
 * - `accentInk` is the accent used as text or icon on the page background (links, prices in
 *   accent, active tabs) — AA against the page surface.
 * - `accentHover` is one visible step from the fill, in the direction that keeps contrast.
 */
export function accentFamily(brand: Oklch, mode: NeutralMode = "tinted"): AccentFamily {
    /** Accent text sits on the tinted wells too, the lowest-contrast surface it meets. */
    const well = neutrals(brand.h, mode).muted!;
    /** Very light brand colours (yellows, mints) read better with dark text than darkened to mud. */
    const inkOnBrand = contrast(brand, INK) > contrast(brand, WHITE) && brand.l > 0.72;
    let accent: Oklch;
    let accentForeground: Oklch;
    if (inkOnBrand) {
        accentForeground = { ...INK, h: brand.h };
        accent = fitLightness(brand, accentForeground, "lighter", TARGET);
    } else {
        accentForeground = WHITE;
        accent = fitLightness(brand, WHITE, "darker", TARGET);
    }
    const step = 0.05;
    const accentHover = inkOnBrand
        ? { ...accent, l: Math.min(1, accent.l + step) }
        : { ...accent, l: Math.max(0, accent.l - step) };
    const accentInk = fitLightness({ ...brand, l: Math.min(brand.l, 0.55) }, well, "darker", TARGET);
    return { accent, accentHover, accentForeground, accentInk };
}

/**
 * The shop accent from its palette (`oklch(…)` or `#rrggbb`). Values are interpolated into a
 * `<style>` tag, so anything that could close it is refused (default accent).
 */
export function readAccent(palette: BrandAccent | null | undefined): Oklch {
    const raw = palette?.accent ?? "";
    if (!/^[\w\s%.,()#-]+$/.test(raw)) return DEFAULT_ACCENT;
    return parseBrandColor(raw) ?? DEFAULT_ACCENT;
}

/** A neutral mode from untrusted input (the tenant payload): anything unknown is `tinted`. */
export function readNeutral(value: unknown): NeutralMode {
    return value === "pure" || value === "warm" ? value : "tinted";
}

/** CSS declarations for the shop palette. */
function paletteDeclarations(brand: Oklch, mode: NeutralMode): string {
    const ramp = neutrals(brand.h, mode);
    const family = accentFamily(brand, mode);
    const vars: [string, string][] = [
        ...Object.entries(ramp).map(([key, value]) => [`--color-${key}`, toCss(value)] as [string, string]),
        ["--color-accent", toCss(family.accent)],
        ["--color-accent-hover", toCss(family.accentHover)],
        ["--color-accent-foreground", toCss(family.accentForeground)],
        ["--color-accent-ink", toCss(family.accentInk)],
        ["--color-ring", toCss(family.accentInk, 0.45)],
    ];
    return vars.map(([key, value]) => `${key}:${value}`).join(";");
}

/**
 * The theme stylesheet injected in `<head>` before first paint. A shop brands its ACCENT; the
 * storefront derives everything else from it so every shop stays coherent and readable: a neutral
 * ramp lightly tinted with the brand hue, and an accent family whose text pairings are AA. Shops
 * are light-only by design (no dark scheme). Status colours (success / warning / danger / info /
 * sale) live in `globals.css` and are never shop-controlled, so a palette can't make an error look
 * like a success.
 */
export function themeStylesheet(palette: BrandAccent | null | undefined, options: { neutral?: NeutralMode } = {}): string {
    const brand = readAccent(palette);
    return `:root{${paletteDeclarations(brand, options.neutral ?? "tinted")};color-scheme:light}`;
}

/** First grapheme of the brand name, upper-cased — the monogram shown when a shop has no logo. */
export function brandMonogram(name: string): string {
    return [...name.trim()][0]?.toUpperCase() ?? "•";
}
