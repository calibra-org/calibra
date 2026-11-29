import {
    AA,
    accentFamily,
    type BrandPalette,
    contrast,
    fitLightness,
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

/** Whether a role set keeps AA for its text on both gradient stops (the invariant tests pin). */
export function dealRolesReadable(roles: BazaarAccentRoles): boolean {
    return contrast(roles.deal, roles.dealForeground) >= AA && contrast(roles.dealStrong, roles.dealForeground) >= AA;
}

/**
 * The bazaar theme stylesheet injected in `<head>` before first paint: the shared shop theme
 * (neutral ramp + accent family, from `themeStylesheet()`), plus the bazaar's derived deal roles.
 * Light only. The palette is validated by `readAccent()` (anything that could close the `<style>`
 * tag falls back to the default accent).
 */
export function bazaarThemeStylesheet(palette: BrandPalette | null | undefined): string {
    const roles = bazaarAccentRoles(readAccent(palette));
    const extra = [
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
