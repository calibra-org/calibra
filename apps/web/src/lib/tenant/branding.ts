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

/** An OKLCH colour with lightness in 0…1. */
export interface Oklch {
    l: number;
    c: number;
    h: number;
}

/**
 * The storefront's default accent (a deep, slightly violet blue) — used when a shop has no branding
 * or its accent is not readable OKLCH. Chosen to sit well on the cool-neutral ramp and to carry
 * white text at AA in both schemes.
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

/** Extract the hue of an `oklch(L C H)` colour, or `null` for any other notation. */
export function oklchHue(color: string): number | null {
    return parseOklch(color)?.h ?? null;
}

/** Serialize an OKLCH colour as CSS. */
export function toCss({ l, c, h }: Oklch, alpha?: number): string {
    const body = `${(l * 100).toFixed(1)}% ${c.toFixed(3)} ${h.toFixed(1)}`;
    return alpha === undefined ? `oklch(${body})` : `oklch(${body} / ${alpha})`;
}

/** WCAG relative luminance of an OKLCH colour (via OKLab → linear sRGB, clipped to gamut). */
export function luminance({ l, c, h }: Oklch): number {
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
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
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

/** The neutral ramp for one scheme, tinted very lightly with the brand hue. */
export function neutrals(hue: number, scheme: "light" | "dark"): Record<string, Oklch> {
    if (scheme === "light") {
        return {
            background: { l: 0.982, c: 0.004, h: hue },
            surface: { l: 1, c: 0, h: hue },
            muted: { l: 0.962, c: 0.007, h: hue },
            raised: { l: 1, c: 0, h: hue },
            field: { l: 1, c: 0, h: hue },
            border: { l: 0.912, c: 0.008, h: hue },
            "border-strong": { l: 0.84, c: 0.012, h: hue },
            foreground: { l: 0.215, c: 0.02, h: hue },
            "muted-foreground": { l: 0.475, c: 0.018, h: hue },
        };
    }
    return {
        background: { l: 0.175, c: 0.012, h: hue },
        surface: { l: 0.212, c: 0.014, h: hue },
        muted: { l: 0.252, c: 0.016, h: hue },
        raised: { l: 0.245, c: 0.016, h: hue },
        field: { l: 0.245, c: 0.015, h: hue },
        border: { l: 0.305, c: 0.016, h: hue },
        "border-strong": { l: 0.38, c: 0.018, h: hue },
        foreground: { l: 0.955, c: 0.006, h: hue },
        "muted-foreground": { l: 0.735, c: 0.014, h: hue },
    };
}

/** The accent family for one scheme, derived from the shop accent with AA guaranteed. */
export interface AccentFamily {
    accent: Oklch;
    accentHover: Oklch;
    accentForeground: Oklch;
    accentInk: Oklch;
}

/**
 * Derive a scheme's accent family from the brand accent:
 * - `accent` (button/badge fill) keeps the brand hue and chroma; its lightness moves just enough
 *   that white (or ink, for very light brand colours) text on it reaches AA.
 * - `accentForeground` is whichever of white / ink reads better on that fill.
 * - `accentInk` is the accent used as text or icon on the page background (links, prices in
 *   accent, active tabs) — AA against the scheme's surface.
 * - `accentHover` is one visible step from the fill, in the direction that keeps contrast.
 */
export function accentFamily(brand: Oklch, scheme: "light" | "dark"): AccentFamily {
    /** Accent text sits on the scheme's tinted wells too, the lowest-contrast surface it meets. */
    const well = neutrals(brand.h, scheme).muted!;
    /** Very light brand colours (yellows, mints) read better with dark text than darkened to mud. */
    const inkOnBrand = contrast(brand, INK) > contrast(brand, WHITE) && brand.l > 0.72;
    let accent: Oklch;
    let accentForeground: Oklch;
    if (inkOnBrand) {
        accentForeground = { ...INK, h: brand.h };
        accent = fitLightness(brand, accentForeground, "lighter", TARGET);
    } else {
        accentForeground = WHITE;
        const base = scheme === "dark" ? { ...brand, l: Math.max(brand.l, 0.5) } : brand;
        accent = fitLightness(base, WHITE, "darker", TARGET);
    }
    const step = 0.05;
    const accentHover = inkOnBrand
        ? { ...accent, l: Math.min(1, accent.l + step) }
        : { ...accent, l: Math.max(0, accent.l - step) };
    const accentInk = fitLightness(
        { ...brand, l: scheme === "dark" ? Math.max(brand.l, 0.72) : Math.min(brand.l, 0.55) },
        well,
        scheme === "dark" ? "lighter" : "darker",
        TARGET,
    );
    return { accent, accentHover, accentForeground, accentInk };
}

/** Values are interpolated into a `<style>` tag, so anything that could close it is refused. */
function readAccent(palette: BrandPalette | null | undefined): Oklch {
    const raw = palette?.accent ?? "";
    if (!/^[\w\s%.,()#-]+$/.test(raw)) return DEFAULT_ACCENT;
    return parseOklch(raw) ?? DEFAULT_ACCENT;
}

/** CSS declarations for one scheme. */
function schemeDeclarations(brand: Oklch, scheme: "light" | "dark"): string {
    const ramp = neutrals(brand.h, scheme);
    const family = accentFamily(brand, scheme);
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
 * ramp lightly tinted with the brand hue (light and a layered dark scheme), and an accent family
 * whose text pairings are AA in both schemes. Status colours (success / warning / danger / info /
 * sale) live in `globals.css` and are never shop-controlled, so a palette can't make an error look
 * like a success.
 */
export function themeStylesheet(palette: BrandPalette | null | undefined): string {
    const brand = readAccent(palette);
    const light = schemeDeclarations(brand, "light");
    const dark = schemeDeclarations(brand, "dark");
    return [
        `:root{${light}}`,
        `:root[data-theme="dark"]{${dark};color-scheme:dark}`,
        `@media (prefers-color-scheme:dark){:root[data-theme="system"]{${dark};color-scheme:dark}}`,
    ].join("\n");
}

/** First grapheme of the brand name, upper-cased — the monogram shown when a shop has no logo. */
export function brandMonogram(name: string): string {
    return [...name.trim()][0]?.toUpperCase() ?? "•";
}
