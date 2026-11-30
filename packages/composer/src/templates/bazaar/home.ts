import { pageTooLong } from "../../core/hints";
import type { PageDefinition, SectionDefinition } from "../../core/manifest";

import { BANNER_PAIR, BANNER_SECTIONS, HERO, PROMO_TILES } from "./banners";
import { defineSection, instance } from "./shared";

/**
 * The bazaar home. Every block the hand-written home rendered is one section type, and the default
 * composition below is that home's exact order (including the full-width bands between blocks), so a
 * shop that never opens the Composer renders exactly as before. Banner sections live in `banners.ts`.
 *
 * Foundation ships the types with their common appearance settings only; the home builder adds each
 * type's own settings (titles, counts, …), presets, hints and the new gallery-only types.
 */
const home = (name: string, spec: Partial<SectionDefinition> & Pick<SectionDefinition, "group" | "icon">) =>
    defineSection(name, { pages: ["home"], zones: ["main"], ...spec });

export const PROMO_STRIP = home("promo_strip", { group: "navigation", icon: "BadgePercent" });
export const SHORTCUTS = home("shortcuts", { group: "navigation", icon: "LayoutGrid" });
export const DEALS_RAIL = home("deals_rail", { group: "products", icon: "Timer" });
export const OFFER_GRIDS = home("offer_grids", { group: "products", icon: "Grid2x2" });
export const CATEGORY_TILES = home("category_tiles", { group: "navigation", icon: "Shapes" });
export const BEST_SELLERS = home("best_sellers", { group: "products", icon: "Trophy" });
export const CATEGORY_RAILS = home("category_rails", { group: "products", icon: "Rows3" });
export const HOME_COLLECTIONS = home("home_collections", { group: "products", icon: "ThumbsUp" });
export const TOP_RATED = home("top_rated", { group: "products", icon: "Star" });
export const BRANDS = home("brands", { group: "navigation", icon: "Award" });
export const NEWEST_RAIL = home("newest_rail", { group: "products", icon: "Sparkles" });
export const RECENTLY_VIEWED = home("recently_viewed", { group: "products", icon: "History" });
export const TRUST_STRIP = home("trust_strip", { group: "trust", icon: "ShieldCheck", position: "last" });

export const HOME_SECTIONS: SectionDefinition[] = [
    PROMO_STRIP,
    SHORTCUTS,
    DEALS_RAIL,
    OFFER_GRIDS,
    CATEGORY_TILES,
    BEST_SELLERS,
    CATEGORY_RAILS,
    HOME_COLLECTIONS,
    TOP_RATED,
    BRANDS,
    NEWEST_RAIL,
    RECENTLY_VIEWED,
    TRUST_STRIP,
];

const BAND = "band";

export const HOME_PAGE: PageDefinition = {
    key: "home",
    label: "composer.pages.home",
    sample: "home",
    zones: [
        { key: "header", label: "composer.zones.header", locked: true, accepts: [] },
        {
            key: "main",
            label: "composer.zones.main",
            locked: false,
            accepts: [...BANNER_SECTIONS, ...HOME_SECTIONS].map((section) => section.type),
            max: 25,
        },
        { key: "footer", label: "composer.zones.footer", locked: true, accepts: [] },
    ],
    settings: [],
    hints: [pageTooLong(15)],
    defaultComposition: () => ({
        zones: {
            main: [
                instance("d_hero", HERO, { source: { legacy_placement: "home_hero" } }),
                instance("d_promo_strip", PROMO_STRIP),
                instance("d_shortcuts", SHORTCUTS),
                instance("d_deals_rail", DEALS_RAIL),
                instance("d_promo_tiles", PROMO_TILES, { source: { legacy_placement: "home_promo" } }),
                instance("d_offer_grids", OFFER_GRIDS),
                instance("d_pair_upper", BANNER_PAIR, { source: { legacy_placement: "home_duo_1" } }),
                instance("d_category_tiles", CATEGORY_TILES, { divider_before: BAND }),
                instance("d_best_sellers", BEST_SELLERS, { divider_before: BAND }),
                instance("d_category_rails", CATEGORY_RAILS),
                instance("d_pair_lower", BANNER_PAIR, { source: { legacy_placement: "home_duo_2" } }),
                instance("d_home_collections", HOME_COLLECTIONS),
                instance("d_top_rated", TOP_RATED),
                instance("d_brands", BRANDS, { divider_before: BAND, divider_after: BAND }),
                instance("d_newest_rail", NEWEST_RAIL),
                instance("d_recently_viewed", RECENTLY_VIEWED),
                instance("d_trust_strip", TRUST_STRIP),
            ],
        },
        settings: {},
    }),
};
