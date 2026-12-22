import type { ThemeDefinition } from "../../core/manifest";

/**
 * The bazaar theme options (owned by the theme builder after Foundation): brand colour presets and
 * swatches, neutral ramps, corner styles and the vetted Persian font pairings. The defaults equal a
 * shop that never customized its branding; the API seeds a new draft's theme from the shop's current
 * branding settings instead, so nothing changes until the merchant edits.
 */
export const BAZAAR_THEME: ThemeDefinition = {
    tones: ["default", "muted", "accent_soft", "accent"],
    neutrals: ["tinted", "pure", "warm"],
    corners: ["sharp", "soft", "round"],
    loginLayouts: ["split", "centered"],
    fonts: [
        { key: "vazirmatn", label: "composer.theme.fonts.vazirmatn" },
        { key: "lalezar", label: "composer.theme.fonts.lalezar" },
        { key: "plex", label: "composer.theme.fonts.plex" },
        { key: "kufi", label: "composer.theme.fonts.kufi" },
        { key: "baloo", label: "composer.theme.fonts.baloo" },
    ],
    swatches: [
        "oklch(60% 0.18 250)",
        "oklch(55% 0.2 265)",
        "oklch(52% 0.22 290)",
        "oklch(55% 0.22 320)",
        "oklch(58% 0.22 10)",
        "oklch(60% 0.2 30)",
        "oklch(66% 0.17 55)",
        "oklch(75% 0.16 80)",
        "oklch(62% 0.15 140)",
        "oklch(55% 0.13 160)",
        "oklch(58% 0.11 185)",
        "oklch(60% 0.12 210)",
        "oklch(45% 0.09 250)",
        "oklch(40% 0.05 280)",
        "oklch(35% 0.02 260)",
        "oklch(50% 0.08 60)",
    ],
    presets: [
        {
            key: "teal_market",
            label: "composer.theme.presets.teal_market",
            values: { brand_color: "oklch(58% 0.11 185)", neutral: "tinted", corners: "soft", fonts: "vazirmatn" },
        },
        {
            key: "amber_light",
            label: "composer.theme.presets.amber_light",
            values: { brand_color: "oklch(66% 0.17 55)", neutral: "warm", corners: "soft", fonts: "vazirmatn" },
        },
        {
            key: "violet_fashion",
            label: "composer.theme.presets.violet_fashion",
            values: { brand_color: "oklch(52% 0.22 290)", neutral: "pure", corners: "round", fonts: "baloo" },
        },
        {
            key: "terracotta_beauty",
            label: "composer.theme.presets.terracotta_beauty",
            values: { brand_color: "oklch(60% 0.2 30)", neutral: "warm", corners: "round", fonts: "lalezar" },
        },
        {
            key: "forest_organic",
            label: "composer.theme.presets.forest_organic",
            values: { brand_color: "oklch(55% 0.13 160)", neutral: "tinted", corners: "soft", fonts: "kufi" },
        },
        {
            key: "mono_minimal",
            label: "composer.theme.presets.mono_minimal",
            values: { brand_color: "oklch(35% 0.02 260)", neutral: "pure", corners: "sharp", fonts: "plex" },
        },
    ],
    defaults: () => ({
        preset: null,
        brand_color: "oklch(60% 0.18 250)",
        neutral: "tinted",
        corners: "soft",
        fonts: "vazirmatn",
        login_layout: "split",
        identity: { name: "", tagline: "", logo: null, favicon: null },
    }),
};
