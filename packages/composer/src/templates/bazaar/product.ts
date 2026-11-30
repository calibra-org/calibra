import type { PageDefinition, SectionDefinition } from "../../core/manifest";

import { defineSection, instance } from "./shared";

/**
 * The bazaar product page: a locked buy box (gallery, title, variants, price, buy bar…), then the
 * `details` column (its order also drives the sticky in-page tabs) and the full-width `rails`.
 * Foundation ships the zones and today's blocks; the product-page builder adds settings, the new
 * blocks (trust items, badges, a chosen collection) and renders the page from its composition.
 */
const details = (name: string, spec: Partial<SectionDefinition> & Pick<SectionDefinition, "group" | "icon">) =>
    defineSection(name, { pages: ["product"], zones: ["details"], ...spec });
const rails = (name: string, spec: Partial<SectionDefinition> & Pick<SectionDefinition, "group" | "icon">) =>
    defineSection(name, { pages: ["product"], zones: ["rails"], ...spec });

export const PDP_DESCRIPTION = details("pdp_description", {
    group: "content",
    icon: "FileText",
    limits: { maxPerPage: 1, required: true },
});
export const PDP_SPECS = details("pdp_specs", { group: "content", icon: "ListTree", limits: { maxPerPage: 1, required: true } });
export const PDP_REVIEWS = details("pdp_reviews", {
    group: "content",
    icon: "MessageSquareText",
    limits: { maxPerPage: 1, required: true },
});
export const PDP_RELATED = rails("pdp_related", { group: "products", icon: "Layers" });
export const PDP_MORE_FROM_BRAND = rails("pdp_more_from_brand", { group: "products", icon: "Award" });
export const PDP_RECENTLY_VIEWED = rails("pdp_recently_viewed", { group: "products", icon: "History" });

export const PRODUCT_SECTIONS: SectionDefinition[] = [
    PDP_DESCRIPTION,
    PDP_SPECS,
    PDP_REVIEWS,
    PDP_RELATED,
    PDP_MORE_FROM_BRAND,
    PDP_RECENTLY_VIEWED,
];

export const PRODUCT_PAGE: PageDefinition = {
    key: "product",
    label: "composer.pages.product",
    sample: "product",
    zones: [
        { key: "buy_box", label: "composer.zones.buy_box", locked: true, accepts: [] },
        {
            key: "details",
            label: "composer.zones.details",
            locked: false,
            accepts: [PDP_DESCRIPTION, PDP_SPECS, PDP_REVIEWS].map((s) => s.type),
        },
        {
            key: "rails",
            label: "composer.zones.rails",
            locked: false,
            accepts: [PDP_RELATED, PDP_MORE_FROM_BRAND, PDP_RECENTLY_VIEWED].map((s) => s.type),
        },
    ],
    settings: [],
    defaultComposition: () => ({
        zones: {
            details: [
                instance("p_description", PDP_DESCRIPTION),
                instance("p_specs", PDP_SPECS),
                instance("p_reviews", PDP_REVIEWS),
            ],
            rails: [
                instance("p_related", PDP_RELATED),
                instance("p_more_brand", PDP_MORE_FROM_BRAND),
                instance("p_recent", PDP_RECENTLY_VIEWED),
            ],
        },
        settings: {},
    }),
};
