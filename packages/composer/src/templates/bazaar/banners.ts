import type { FieldDefinition, SlidesField } from "../../core/fields";
import { type HintRule, preferFirst } from "../../core/hints";
import { CONTENT_PAGE, type SectionDefinition } from "../../core/manifest";
import type { Slide } from "../../core/types";

import { defineSection, dividerFields, widthField } from "./shared";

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

/** Where a slide stands at `now`: shown, waiting for its start, past its end, or switched off. */
export type SlideStatus = "live" | "scheduled" | "ended" | "off";

export function slideStatus(slide: Pick<Slide, "active" | "starts_at" | "ends_at">, now: number): SlideStatus {
    if (slide.active === false) return "off";
    const start = slide.starts_at ? Date.parse(slide.starts_at) : null;
    const end = slide.ends_at ? Date.parse(slide.ends_at) : null;
    if (end !== null && !Number.isNaN(end) && end <= now) return "ended";
    if (start !== null && !Number.isNaN(start) && start > now) return "scheduled";
    return "live";
}

/** The slides a shopper sees at `now`, in order (switched-off and out-of-window ones dropped). */
export function liveSlides<T extends Pick<Slide, "active" | "starts_at" | "ends_at">>(slides: readonly T[], now: number): T[] {
    return slides.filter((slide) => slideStatus(slide, now) === "live");
}

/** Whether a banner section reads its own slides (no legacy placement left to read). */
export function readsOwnSlides(settings: Record<string, unknown>): boolean {
    const legacy = settings.source as { legacy_placement?: string } | null | undefined;
    return !legacy?.legacy_placement;
}

function slideCount(settings: Record<string, unknown>): number {
    return Array.isArray(settings.slides) ? settings.slides.length : 0;
}

/**
 * "This section is empty: add a banner" for banner sections that show nothing without slides.
 * `unless` opts out while the section has a fallback to show instead (the hero's product slides).
 */
const emptySlides =
    (name: string, unless?: (settings: Record<string, unknown>) => boolean): HintRule =>
    ({ section }) =>
        readsOwnSlides(section.settings) && slideCount(section.settings) === 0 && !unless?.(section.settings)
            ? {
                  id: "slides_empty",
                  level: "warning",
                  message: `composer.sections.${name}.hint_empty`,
                  action: { kind: "open_field", field: "slides" },
              }
            : null;

/** "Add at least 3 banners for a carousel" while a carousel has fewer. */
const fewSlides =
    (name: string, min: number): HintRule =>
    ({ section }) => {
        const count = slideCount(section.settings);
        return readsOwnSlides(section.settings) && count > 0 && count < min
            ? {
                  id: "slides_few",
                  level: "tip",
                  message: `composer.sections.${name}.hint_few`,
                  params: { min },
                  action: { kind: "open_field", field: "slides" },
              }
            : null;
    };

const hasFallback = (settings: Record<string, unknown>) => settings.fallback !== "none";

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
        widthField,
        ...dividerFields,
    ],
    hints: [preferFirst("composer.hints.hero_first"), fewSlides("hero", 3), emptySlides("hero", hasFallback)],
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
    hints: [emptySlides("promo_tiles")],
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
    hints: [emptySlides("banner_pair", hasFallback)],
});

/**
 * One full-width image with a link (a seasonal campaign, a brand story). Gallery-only: it has no
 * legacy placement, so a new one starts empty and the merchant drops its artwork in.
 */
export const IMAGE_BANNER = defineSection("image_banner", {
    pages: ["home", CONTENT_PAGE],
    zones: ["main"],
    group: "banners",
    icon: "Image",
    limits: { maxPerPage: 4, duplicable: true },
    settings: [
        {
            key: "slides",
            kind: "slides",
            label: "composer.sections.image_banner.field_image",
            group: "content",
            min: 0,
            max: 1,
            aspect: { desktop: [1800, 400], mobile: [1200, 600] },
            fields: ["title", "subtitle", "cta", "schedule", "mobile_image"],
        },
        widthField,
        ...dividerFields,
    ],
    hints: [emptySlides("image_banner")],
});

export const BANNER_SECTIONS: SectionDefinition[] = [HERO, PROMO_TILES, BANNER_PAIR, IMAGE_BANNER];

/** The `slides` field of a section type (every banner type has exactly one). */
export function slidesFieldOf(definition: SectionDefinition | undefined): SlidesField | undefined {
    return definition?.settings.find((field): field is SlidesField => field.kind === "slides");
}
