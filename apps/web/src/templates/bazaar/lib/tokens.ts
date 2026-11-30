import {
    AA,
    accentFamily,
    type BrandAccent,
    contrast,
    DEFAULT_ACCENT,
    fitLightness,
    type NeutralMode,
    neutrals,
    type Oklch,
    parseBrandColor,
    readAccent,
    readNeutral,
    themeStylesheet,
    toCss,
} from "#/lib/tenant/branding";

/** Aim a little above AA so CSS serialization rounding can never dip below it. */
const TARGET = AA + 0.1;

/** The bazaar-only colours derived from a shop accent. */
export interface BazaarAccentRoles {
    /** The deal band / deal badge fill (the accent fill itself). */
    deal: Oklch;
    /** The second stop of deal and hero gradients: a deeper, slightly hue-shifted accent. */
    dealStrong: Oklch;
    /** Text and icons on `deal` and `dealStrong`. */
    dealForeground: Oklch;
}

/**
 * Derive the bazaar's deal roles from the brand accent. `dealStrong` moves one step away from the
 * fill (darker under white text, lighter under ink text) with a small hue shift for a gradient that
 * reads as one colour, and is then refitted so `dealForeground` stays AA on BOTH gradient stops —
 * any text placed on a deal band is readable wherever the gradient lands.
 */
export function bazaarAccentRoles(brand: Oklch): BazaarAccentRoles {
    const family = accentFamily(brand);
    const inkText = family.accentForeground.l < 0.5;
    const shifted: Oklch = {
        l: inkText ? Math.min(1, family.accent.l + 0.06) : Math.max(0, family.accent.l - 0.09),
        c: Math.min(0.3, family.accent.c * 1.05),
        h: (family.accent.h + 12) % 360,
    };
    const dealStrong = fitLightness(shifted, family.accentForeground, inkText ? "lighter" : "darker", TARGET);
    return { deal: family.accent, dealStrong, dealForeground: family.accentForeground };
}

/** How much accent the bazaar's soft accent fill mixes into the surface (chips, badges, active nav). */
export const ACCENT_SOFT_MIX = 0.11;

/** Non-text contrast WCAG 1.4.11 asks of focus rings and control boundaries. */
export const NON_TEXT = 3;

/** The bazaar's accent-as-text roles. */
export interface BazaarAccentTextRoles {
    /** The soft accent fill: `ACCENT_SOFT_MIX` of the accent over the surface, mixed in OKLCH. */
    accentSoft: Oklch;
    /** Accent text and icons: AA on the surface, the muted wells AND the soft accent fill. */
    accentInk: Oklch;
    /** The focus ring: the accent ink at full strength (3:1 or better on every surface). */
    ring: Oklch;
    /** Unchecked checkbox / radio borders and the off switch track: 3:1 on the surface and wells. */
    controlBorder: Oklch;
}

/**
 * The bazaar puts accent text on `accent-soft` (countdown digits, "featured" badges, active chips,
 * secondary buttons, the active bottom-nav item), a darker fill than the muted well the shared
 * `accentInk` is fitted against — so it is refitted here against the soft fill as well. The ring
 * reuses that ink at full opacity; the shared theme's 45% ring is below 3:1 on white.
 */
export function bazaarAccentTextRoles(brand: Oklch, mode: NeutralMode = "tinted"): BazaarAccentTextRoles {
    const family = accentFamily(brand, mode);
    const surface = neutrals(brand.h, mode).surface!;
    const accentSoft: Oklch = {
        l: surface.l + (family.accent.l - surface.l) * ACCENT_SOFT_MIX,
        c: surface.c + (family.accent.c - surface.c) * ACCENT_SOFT_MIX,
        h: family.accent.h,
    };
    const accentInk = fitLightness(family.accentInk, accentSoft, "darker", TARGET);
    const ramp = neutrals(brand.h, mode);
    const controlBorder = fitLightness({ ...ramp["border-strong"]!, l: 0.62 }, ramp.muted!, "darker", NON_TEXT + 0.1);
    return { accentSoft, accentInk, ring: accentInk, controlBorder };
}

/** Whether a role set keeps AA for its text on both gradient stops (the invariant tests pin). */
export function dealRolesReadable(roles: BazaarAccentRoles): boolean {
    return contrast(roles.deal, roles.dealForeground) >= AA && contrast(roles.dealStrong, roles.dealForeground) >= AA;
}

/** The corner styles a theme picks from (`soft` is the template's original look). */
export type CornerStyle = "sharp" | "soft" | "round";

/** The radius tokens per corner style (`soft` equals the values in `styles.css`). */
export const BAZAAR_RADII: Record<CornerStyle, Record<string, string>> = {
    sharp: { control: "0.25rem", card: "0.25rem", tile: "0.375rem", banner: "0.5rem", sheet: "0.75rem", pill: "9999px" },
    soft: { control: "0.5rem", card: "0.5rem", tile: "0.75rem", banner: "1rem", sheet: "1rem", pill: "9999px" },
    round: { control: "0.75rem", card: "1rem", tile: "1.25rem", banner: "1.5rem", sheet: "1.5rem", pill: "9999px" },
};

/** A vetted font pairing: the body family and the section-heading family (CSS variables from `next/font`). */
export interface FontPairing {
    body: string;
    heading: string;
    /** Single-weight display faces must not be synthesized bold. */
    headingSynthesis: "auto" | "none";
}

/**
 * The vetted Persian font pairings (keys match the composer manifest's `theme.fonts`). Every family
 * is declared in `lib/theme-fonts.ts` without preload, so a shop downloads only the faces it uses.
 * Latin runs fall back to Inter in every pairing.
 */
export const BAZAAR_FONT_PAIRINGS: Record<string, FontPairing> = {
    vazirmatn: { body: "--font-vazirmatn", heading: "--font-vazirmatn", headingSynthesis: "auto" },
    lalezar: { body: "--font-vazirmatn", heading: "--font-lalezar", headingSynthesis: "none" },
    plex: { body: "--font-plex-arabic", heading: "--font-plex-arabic", headingSynthesis: "auto" },
    kufi: { body: "--font-noto-sans-arabic", heading: "--font-noto-kufi", headingSynthesis: "auto" },
    baloo: { body: "--font-baloo", heading: "--font-baloo", headingSynthesis: "auto" },
};

const FALLBACK_STACK = "var(--font-inter), ui-sans-serif, system-ui, sans-serif";

/** The theme options besides the accent. Unknown values (untrusted tenant payload) fall back to the defaults. */
export interface BazaarThemeOptions {
    neutral?: unknown;
    corners?: unknown;
    fonts?: unknown;
}

function readCorners(value: unknown): CornerStyle {
    return value === "sharp" || value === "round" ? value : "soft";
}

function readFonts(value: unknown): FontPairing {
    return (
        (typeof value === "string" && Object.hasOwn(BAZAAR_FONT_PAIRINGS, value) ? BAZAAR_FONT_PAIRINGS[value] : null) ??
        BAZAAR_FONT_PAIRINGS.vazirmatn!
    );
}

/** The corner + font declarations of a theme (every value from a lookup table, never from input). */
function shapeDeclarations(options: BazaarThemeOptions): string {
    const radii = BAZAAR_RADII[readCorners(options.corners)];
    const fonts = readFonts(options.fonts);
    return [
        ...Object.entries(radii).map(([key, value]) => `--radius-${key}:${value}`),
        `--font-sans:var(${fonts.body}), ${FALLBACK_STACK}`,
        `--font-heading:var(${fonts.heading}), var(${fonts.body}), ${FALLBACK_STACK}`,
        `--font-heading-synthesis:${fonts.headingSynthesis}`,
    ].join(";");
}

/**
 * The bazaar theme stylesheet injected in `<head>` before first paint: the shared shop theme
 * (neutral ramp + accent family, from `themeStylesheet()`), plus the bazaar's derived deal roles,
 * its accent-text roles (which override the shared accent ink and ring), the corner radii and the
 * font pairing. Light only. The accent is validated by `readAccent()` (anything that could close
 * the `<style>` tag falls back to the default accent); every other value comes from a lookup table.
 */
export function bazaarThemeStylesheet(palette: BrandAccent | null | undefined, options: BazaarThemeOptions = {}): string {
    const brand = readAccent(palette);
    const neutral = readNeutral(options.neutral);
    const roles = bazaarAccentRoles(brand);
    const text = bazaarAccentTextRoles(brand, neutral);
    const extra = [
        `--color-accent-soft:${toCss(text.accentSoft)}`,
        `--color-accent-ink:${toCss(text.accentInk)}`,
        `--color-ring:${toCss(text.ring)}`,
        `--color-control-border:${toCss(text.controlBorder)}`,
        `--color-deal:${toCss(roles.deal)}`,
        `--color-deal-strong:${toCss(roles.dealStrong)}`,
        `--color-deal-foreground:${toCss(roles.dealForeground)}`,
        shapeDeclarations(options),
    ].join(";");
    return `${themeStylesheet(palette, { neutral })}:root{${extra}}`;
}

/** The Composer theme fields the stylesheet reads (a structural subset of `ThemeSettings`). */
export interface BazaarThemeInput {
    brand_color: string;
    neutral: string;
    corners: string;
    fonts: string;
}

/** The stylesheet of a Composer theme (the editor's live preview and the canvas frame's draft render). */
export function bazaarThemeFromSettings(theme: BazaarThemeInput): string {
    return bazaarThemeStylesheet(
        { accent: theme.brand_color },
        { neutral: theme.neutral, corners: theme.corners, fonts: theme.fonts },
    );
}

/** What the theme engine made of a brand colour: the fill that renders and whether it had to move. */
export interface BrandReport {
    /** The brand colour as given (null when unreadable: the default accent renders). */
    input: Oklch | null;
    /** The accent fill that renders. */
    accent: Oklch;
    /** Text on the fill: white or ink. */
    foreground: "white" | "ink";
    /** The text colour on the fill. */
    onAccent: Oklch;
    /** Contrast of that text on the fill (AA or better). */
    ratio: number;
    /** The engine changed the lightness for readability. */
    adjusted: boolean;
    /** Accent-as-text on the page (links, prices in accent). */
    ink: Oklch;
}

/** Explains the derivation for the theme panel's contrast feedback. */
export function brandReport(color: string, neutral: unknown = "tinted"): BrandReport {
    const parsed = parseBrandColor(color);
    const input = parsed ?? DEFAULT_ACCENT;
    const family = accentFamily(input, readNeutral(neutral));
    return {
        input: parsed,
        accent: family.accent,
        foreground: family.accentForeground.l > 0.5 ? "white" : "ink",
        onAccent: family.accentForeground,
        ratio: contrast(family.accent, family.accentForeground),
        adjusted: Math.abs(family.accent.l - input.l) > 0.02,
        ink: family.accentInk,
    };
}

/**
 * Every colour token a bazaar component may reference. The CSS theme (`styles.css`) must define
 * each one — the token test reads the stylesheet and fails on a missing name, so a component can
 * never style itself with a token that silently resolves to nothing.
 */
export const BAZAAR_COLOR_TOKENS = [
    "background",
    "surface",
    "muted",
    "raised",
    "field",
    "border",
    "border-strong",
    "control-border",
    "foreground",
    "muted-foreground",
    "accent",
    "accent-hover",
    "accent-foreground",
    "accent-ink",
    "ring",
    "accent-soft",
    "success",
    "success-ink",
    "success-soft",
    "warning",
    "warning-ink",
    "warning-soft",
    "danger",
    "danger-ink",
    "danger-soft",
    "info",
    "info-ink",
    "info-soft",
    "sale",
    "sale-foreground",
    "sale-ink",
    "star",
    "overlay",
    "deal",
    "deal-strong",
    "deal-foreground",
    "deal-ink",
    "fast",
    "fast-foreground",
    "divider",
    "band",
    "scrim",
    "chip",
    "chip-active",
    "toast",
    "toast-foreground",
] as const;
