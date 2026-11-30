import {
    AA,
    accentFamily,
    type BrandPalette,
    contrast,
    fitLightness,
    neutrals,
    type Oklch,
    readAccent,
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
export function bazaarAccentTextRoles(brand: Oklch): BazaarAccentTextRoles {
    const family = accentFamily(brand);
    const surface = neutrals(brand.h).surface!;
    const accentSoft: Oklch = {
        l: surface.l + (family.accent.l - surface.l) * ACCENT_SOFT_MIX,
        c: surface.c + (family.accent.c - surface.c) * ACCENT_SOFT_MIX,
        h: family.accent.h,
    };
    const accentInk = fitLightness(family.accentInk, accentSoft, "darker", TARGET);
    const ramp = neutrals(brand.h);
    const controlBorder = fitLightness({ ...ramp["border-strong"]!, l: 0.62 }, ramp.muted!, "darker", NON_TEXT + 0.1);
    return { accentSoft, accentInk, ring: accentInk, controlBorder };
}

/** Whether a role set keeps AA for its text on both gradient stops (the invariant tests pin). */
export function dealRolesReadable(roles: BazaarAccentRoles): boolean {
    return contrast(roles.deal, roles.dealForeground) >= AA && contrast(roles.dealStrong, roles.dealForeground) >= AA;
}

/**
 * The bazaar theme stylesheet injected in `<head>` before first paint: the shared shop theme
 * (neutral ramp + accent family, from `themeStylesheet()`), plus the bazaar's derived deal roles
 * and its accent-text roles (which override the shared accent ink and ring).
 * Light only. The palette is validated by `readAccent()` (anything that could close the `<style>`
 * tag falls back to the default accent).
 */
export function bazaarThemeStylesheet(palette: BrandPalette | null | undefined): string {
    const brand = readAccent(palette);
    const roles = bazaarAccentRoles(brand);
    const text = bazaarAccentTextRoles(brand);
    const extra = [
        `--color-accent-soft:${toCss(text.accentSoft)}`,
        `--color-accent-ink:${toCss(text.accentInk)}`,
        `--color-ring:${toCss(text.ring)}`,
        `--color-control-border:${toCss(text.controlBorder)}`,
        `--color-deal:${toCss(roles.deal)}`,
        `--color-deal-strong:${toCss(roles.dealStrong)}`,
        `--color-deal-foreground:${toCss(roles.dealForeground)}`,
    ].join(";");
    return `${themeStylesheet(palette)}:root{${extra}}`;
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
