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

/** Fallback hue when the accent is not an `oklch()` string we can read. */
const DEFAULT_HUE = 230;

/** Extract the hue of an `oklch(L C H)` colour, or `null` for any other notation. */
export function oklchHue(color: string): number | null {
    const match = /^oklch\(\s*[\d.]+%?\s+[\d.]+\s+([\d.]+)/i.exec(color.trim());
    if (!match) return null;
    const hue = Number(match[1]);
    return Number.isFinite(hue) ? hue : null;
}

/** CSS declarations (`--color-x: value;`) for one palette. */
function declarations(palette: BrandPalette): string {
    return [
        `--color-background:${palette.background}`,
        `--color-foreground:${palette.foreground}`,
        `--color-muted:${palette.muted}`,
        `--color-muted-foreground:${palette.mutedForeground}`,
        `--color-border:${palette.border}`,
        `--color-accent:${palette.accent}`,
        `--color-accent-foreground:${palette.accentForeground}`,
    ].join(";");
}

/**
 * A dark counterpart of the shop palette. Shops brand a single (light) palette; the dark scheme
 * keeps their accent and tints the neutral surfaces with the accent hue so the shop still reads as
 * itself at night.
 */
export function darkPalette(palette: BrandPalette): BrandPalette {
    const hue = oklchHue(palette.accent) ?? DEFAULT_HUE;
    return {
        background: `oklch(17% 0.015 ${hue})`,
        foreground: `oklch(95% 0.01 ${hue})`,
        muted: `oklch(23% 0.02 ${hue})`,
        mutedForeground: `oklch(72% 0.02 ${hue})`,
        border: `oklch(31% 0.02 ${hue})`,
        accent: palette.accent,
        accentForeground: palette.accentForeground,
    };
}

/** Values are interpolated into a `<style>` tag, so anything that could close it is refused. */
function safe(palette: BrandPalette): BrandPalette {
    const clean = (value: string, fallback: string) => (/^[\w\s%.,()#-]+$/.test(value) ? value : fallback);
    return {
        background: clean(palette.background, "oklch(99% 0 0)"),
        foreground: clean(palette.foreground, "oklch(20% 0 0)"),
        muted: clean(palette.muted, "oklch(96% 0 0)"),
        mutedForeground: clean(palette.mutedForeground, "oklch(50% 0 0)"),
        border: clean(palette.border, "oklch(90% 0 0)"),
        accent: clean(palette.accent, "oklch(60% 0.16 230)"),
        accentForeground: clean(palette.accentForeground, "oklch(99% 0 0)"),
    };
}

/**
 * The theme stylesheet injected in `<head>` before first paint: the shop palette for the light
 * scheme, its derived dark scheme for `data-theme="dark"`, and for `data-theme="system"` when the OS
 * prefers dark. Tailwind's token utilities (`bg-background`, `text-accent`, …) then resolve to the
 * shop's colours with no flash of the baseline theme.
 */
export function themeStylesheet(palette: BrandPalette): string {
    const light = safe(palette);
    const dark = darkPalette(light);
    return [
        `:root{${declarations(light)}}`,
        `:root[data-theme="dark"]{${declarations(dark)};color-scheme:dark}`,
        `@media (prefers-color-scheme:dark){:root[data-theme="system"]{${declarations(dark)};color-scheme:dark}}`,
    ].join("\n");
}

/** First grapheme of the brand name, upper-cased — the monogram shown when a shop has no logo. */
export function brandMonogram(name: string): string {
    return [...name.trim()][0]?.toUpperCase() ?? "•";
}
