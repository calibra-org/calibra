import type { FieldDefinition } from "../../core/fields";
import { preferFirst } from "../../core/hints";
import type { SectionDefinition } from "../../core/manifest";

import { defineSection, dividerFields } from "./shared";

/**
 * The bazaar's banner-bearing sections (owned by the banners builder after Foundation). Each carries
 * a `slides` field and, in the shipped default composition, a hidden `source` pointing at the shop's
 * legacy `banners` placement: the renderer reads that placement exactly as before until the merchant
 * first edits the section's slides (adoption copies them into the design).
 */

/** The legacy placements a banner section can still read from (`/storefront/placements`). */
export const LEGACY_PLACEMENTS = ["home_hero", "home_promo", "home_duo_1", "home_duo_2"];

const source: FieldDefinition = {
    key: "source",
    kind: "legacy_source",
    label: "composer.fields.source",
    hidden: true,
    placements: LEGACY_PLACEMENTS,
};

export const HERO = defineSection("hero", {
    pages: ["home"],
    zones: ["main"],
    group: "banners",
    icon: "GalleryHorizontal",
    position: "first",
    settings: [
        source,
        {
            key: "slides",
            kind: "slides",
            label: "composer.fields.slides",
            group: "content",
            min: 0,
            max: 10,
            recommendedMin: 3,
            aspect: { desktop: [1800, 500], mobile: [1200, 600] },
            fields: ["title", "subtitle", "cta", "schedule", "mobile_image"],
        },
        {
            key: "fallback",
            kind: "segmented",
            label: "composer.fields.hero_fallback",
            group: "content",
            options: [
                { value: "products", label: "composer.options.hero_fallback.products" },
                { value: "none", label: "composer.options.hero_fallback.none" },
            ],
            default: "products",
        },
        ...dividerFields,
    ],
    hints: [preferFirst("composer.hints.hero_first")],
});

export const PROMO_TILES = defineSection("promo_tiles", {
    pages: ["home"],
    zones: ["main"],
    group: "banners",
    icon: "LayoutGrid",
    limits: { maxPerPage: 3, duplicable: true },
    settings: [
        source,
        {
            key: "slides",
            kind: "slides",
            label: "composer.fields.slides",
            group: "content",
            min: 0,
            max: 4,
            aspect: { desktop: [900, 450] },
            fields: ["title", "subtitle", "cta", "schedule"],
        },
        ...dividerFields,
    ],
});

export const BANNER_PAIR = defineSection("banner_pair", {
    pages: ["home"],
    zones: ["main"],
    group: "banners",
    icon: "Columns2",
    limits: { maxPerPage: 4, duplicable: true },
    settings: [
        source,
        {
            key: "slides",
            kind: "slides",
            label: "composer.fields.slides",
            group: "content",
            min: 0,
            max: 2,
            aspect: { desktop: [1200, 400], mobile: [1200, 600] },
            fields: ["title", "subtitle", "cta", "schedule", "mobile_image"],
        },
        {
            key: "fallback",
            kind: "segmented",
            label: "composer.fields.pair_fallback",
            group: "content",
            options: [
                { value: "automatic", label: "composer.options.pair_fallback.automatic" },
                { value: "none", label: "composer.options.pair_fallback.none" },
            ],
            default: "automatic",
        },
        ...dividerFields,
    ],
});

export const BANNER_SECTIONS: SectionDefinition[] = [HERO, PROMO_TILES, BANNER_PAIR];
