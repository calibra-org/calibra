import type { PageDefinition, SectionDefinition } from "../../core/manifest";

import { defineSection, instance } from "./shared";

/**
 * The bazaar listing / category page: the `landing` zone (a category with sub-categories and no
 * filters), the `above_grid` zone, and the locked grid (chips, filters, sort, results, pager). Page
 * settings pick the default sort (only when the URL has none) and the card style. Foundation ships
 * the zones and today's landing blocks; the listing builder adds settings, the new blocks and renders
 * the page from its composition.
 */
const landing = (name: string, spec: Partial<SectionDefinition> & Pick<SectionDefinition, "group" | "icon">) =>
    defineSection(name, { pages: ["listing"], zones: ["landing"], ...spec });

export const CAT_SUBCATEGORIES = landing("cat_subcategories", { group: "navigation", icon: "Shapes" });
export const CAT_DEALS = landing("cat_deals", { group: "products", icon: "Timer" });
export const CAT_PRICE_TILES = landing("cat_price_tiles", { group: "navigation", icon: "Tags" });
export const CAT_RANKED = landing("cat_ranked", { group: "products", icon: "Trophy" });
export const CAT_NEWEST = landing("cat_newest", { group: "products", icon: "Sparkles" });
export const CAT_FEATURED = landing("cat_featured", { group: "products", icon: "ThumbsUp" });
export const CAT_SEE_ALL = landing("cat_see_all", {
    group: "navigation",
    icon: "ArrowLeft",
    position: "last",
    limits: { maxPerPage: 1, required: true },
});

export const LISTING_SECTIONS: SectionDefinition[] = [
    CAT_SUBCATEGORIES,
    CAT_DEALS,
    CAT_PRICE_TILES,
    CAT_RANKED,
    CAT_NEWEST,
    CAT_FEATURED,
    CAT_SEE_ALL,
];

/** The listing sorts a merchant may make the default (`default` = the shop's own order). */
export const LISTING_SORTS = ["default", "popularity", "newest", "price_asc", "price_desc", "discount"];

export const LISTING_PAGE: PageDefinition = {
    key: "listing",
    label: "composer.pages.listing",
    sample: "category",
    zones: [
        { key: "landing", label: "composer.zones.landing", locked: false, accepts: LISTING_SECTIONS.map((s) => s.type) },
        { key: "above_grid", label: "composer.zones.above_grid", locked: false, accepts: [] },
        { key: "grid", label: "composer.zones.grid", locked: true, accepts: [] },
    ],
    settings: [
        {
            key: "default_sort",
            kind: "select",
            label: "composer.fields.default_sort",
            group: "content",
            options: LISTING_SORTS.map((value) => ({ value, label: `composer.options.sort.${value}` })),
            default: "default",
        },
        {
            key: "card_style",
            kind: "segmented",
            label: "composer.fields.card_style",
            group: "appearance",
            options: ["standard", "dense", "list"].map((value) => ({ value, label: `composer.options.card_style.${value}` })),
            default: "standard",
        },
    ],
    defaultComposition: () => ({
        zones: {
            landing: [
                instance("l_subcategories", CAT_SUBCATEGORIES),
                instance("l_deals", CAT_DEALS),
                instance("l_price_tiles", CAT_PRICE_TILES),
                instance("l_ranked", CAT_RANKED),
                instance("l_newest", CAT_NEWEST),
                instance("l_featured", CAT_FEATURED),
                instance("l_see_all", CAT_SEE_ALL),
            ],
            above_grid: [],
        },
        settings: { default_sort: "default", card_style: "standard" },
    }),
};
