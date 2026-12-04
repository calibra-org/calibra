import type { FieldDefinition, TextField } from "../../core/fields";
import { type HintRule, pageTooLong } from "../../core/hints";
import { CONTENT_PAGE, type PageDefinition, type SectionDefinition } from "../../core/manifest";
import type { LocalizedText, Slide } from "../../core/types";

import { defineSection, dividerFields, instance } from "./shared";

/**
 * The bazaar listing / category page.
 *
 * - `landing`: a category with sub-categories and no filters in the URL (breadcrumbs and the title
 *   row stay fixed above it). The default composition is the hand-written landing's exact order,
 *   including its two full-width bands around the ranked best sellers.
 * - `above_grid`: between the listing's title and its chip bar (a leaf or filtered category).
 * - `grid`: locked (chips, filters, sort, results, pager).
 *
 * Page settings pick the default sort (only when the URL carries none, so shared links keep
 * working; also honoured by `/products`) and the card style (also honoured by search, deals and
 * collection pages).
 */
const PAGE = "listing";

const landing = (name: string, spec: Partial<SectionDefinition> & Pick<SectionDefinition, "group" | "icon">) =>
    defineSection(name, { pages: [PAGE], zones: ["landing"], ...spec });
const anywhere = (name: string, spec: Partial<SectionDefinition> & Pick<SectionDefinition, "group" | "icon">) =>
    defineSection(name, { pages: [PAGE], zones: ["landing", "above_grid"], ...spec });

/** Message key of a listing section's own copy (`composer.sections.<name>.<path>`). */
const key = (name: string, path: string) => `composer.sections.${name}.${path}`;

/** An optional heading override: empty = the storefront's own heading ("Best sellers in <category>"). */
function titleField(name: string): TextField {
    return {
        key: "title",
        kind: "text",
        label: "composer.sections.cat_common.fields.title",
        help: "composer.sections.cat_common.fields.title_help",
        group: "content",
        maxLength: 60,
        inline: true,
        placeholder: key(name, "label"),
        default: null,
    };
}

const toneField = (fallback: "default" | "muted" | "accent_soft"): FieldDefinition => ({
    key: "tone",
    kind: "tone",
    label: "composer.sections.cat_common.fields.tone",
    group: "appearance",
    allowed: ["default", "muted", "accent_soft"],
    default: fallback,
});

const withTitle = (name: string): FieldDefinition[] => [titleField(name), ...dividerFields];

const isEmptyText = (value: unknown): boolean => {
    const text = value as LocalizedText | null | undefined;
    return !text || ((text.fa ?? "").trim() === "" && (text.en ?? "").trim() === "");
};

const emptyWhen =
    (name: string, field: string, empty: (settings: Record<string, unknown>) => boolean): HintRule =>
    ({ section }) =>
        empty(section.settings)
            ? { id: "empty", level: "warning", message: key(name, "hints.empty"), action: { kind: "open_field", field } }
            : null;

/** A section that belongs at the end of its zone ("see all products" closes the landing). */
const preferLast =
    (message: string): HintRule =>
    ({ index, sections }) =>
        sections.slice(index + 1).some((s) => !(s.hidden?.mobile && s.hidden?.desktop))
            ? { id: "prefer_last", level: "tip", message }
            : null;

export const CAT_SUBCATEGORIES = landing("cat_subcategories", {
    group: "navigation",
    icon: "Shapes",
    settings: withTitle("cat_subcategories"),
});
export const CAT_DEALS = landing("cat_deals", { group: "products", icon: "Timer", settings: withTitle("cat_deals") });
export const CAT_PRICE_TILES = landing("cat_price_tiles", {
    group: "navigation",
    icon: "Tags",
    settings: withTitle("cat_price_tiles"),
});
/**
 * v2: the classic landing draws a full-width band before and after the ranked list. v1 (the
 * Foundation skeleton) stored it without them, so a v1 instance still on the untouched `none` / `none`
 * gets the bands back on read.
 */
/**
 * The category's ranked list: best sellers (default) or, with `rank: trending`, what is rising in the
 * category this week (W16, rails only: a listing's `default_sort` never offers it), falling back to the
 * best sellers when too few items trend.
 */
export const CAT_RANKED = landing("cat_ranked", {
    group: "products",
    icon: "Trophy",
    v: 2,
    settings: [
        titleField("cat_ranked"),
        {
            key: "rank",
            kind: "select",
            label: "composer.sections.cat_common.fields.rank",
            group: "content",
            options: [
                { value: "best_selling", label: "composer.sections.cat_common.options.rank.best_selling" },
                { value: "trending", label: "composer.sections.cat_common.options.rank.trending" },
            ],
            default: "best_selling",
        },
        ...dividerFields,
    ],
    migrate: (from, settings) => {
        if (from >= 2) return settings;
        const untouched = (value: unknown) => value === undefined || value === "none";
        return untouched(settings.divider_before) && untouched(settings.divider_after)
            ? { ...settings, divider_before: "band", divider_after: "band" }
            : settings;
    },
});
export const CAT_NEWEST = landing("cat_newest", { group: "products", icon: "Sparkles", settings: withTitle("cat_newest") });
export const CAT_FEATURED = landing("cat_featured", {
    group: "products",
    icon: "ThumbsUp",
    settings: withTitle("cat_featured"),
});
export const CAT_SEE_ALL = landing("cat_see_all", {
    group: "navigation",
    icon: "ArrowLeft",
    position: "last",
    limits: { maxPerPage: 1, required: true },
    hints: [preferLast(key("cat_see_all", "hints.last"))],
});

/** The current category's picture and short copy (its description unless the merchant writes one). */
export const CAT_BANNER = defineSection("cat_banner", {
    pages: [PAGE],
    zones: ["above_grid"],
    group: "banners",
    icon: "Image",
    position: "first",
    settings: [
        {
            key: "body",
            kind: "textarea",
            label: key("cat_banner", "fields.body"),
            help: key("cat_banner", "fields.body_help"),
            group: "content",
            maxLength: 240,
            default: null,
        },
        { key: "show_count", kind: "toggle", label: key("cat_banner", "fields.show_count"), group: "content", default: true },
        toneField("muted"),
    ],
});

/** A banner carousel (one slide is a single banner). Artwork goes through the media pipeline. */
export const CAT_BANNERS = anywhere("cat_banners", {
    group: "banners",
    icon: "GalleryHorizontal",
    limits: { maxPerPage: 2, duplicable: true },
    settings: [
        {
            key: "slides",
            kind: "slides",
            label: "composer.fields.slides",
            group: "content",
            min: 0,
            max: 6,
            recommendedMin: 3,
            aspect: { desktop: [1800, 400], mobile: [1200, 600] },
            fields: ["title", "subtitle", "cta", "schedule", "mobile_image"],
        },
        ...dividerFields,
    ],
    hints: [
        emptyWhen("cat_banners", "slides", (s) => !Array.isArray(s.slides) || s.slides.length === 0),
        ({ section }) => {
            const slides = (section.settings.slides as Slide[] | undefined) ?? [];
            return slides.length === 2
                ? {
                      id: "carousel_min",
                      level: "tip",
                      message: key("cat_banners", "hints.carousel_min"),
                      action: { kind: "open_field", field: "slides" },
                  }
                : null;
        },
    ],
});

/** One chosen collection as a rail ("featured in this category"). */
export const CAT_COLLECTION = anywhere("cat_collection", {
    group: "products",
    icon: "LayoutList",
    limits: { maxPerPage: 3, duplicable: true },
    settings: [
        {
            key: "collection",
            kind: "collection",
            label: key("cat_collection", "fields.collection"),
            group: "content",
            required: true,
        },
        { ...titleField("cat_collection"), help: key("cat_collection", "fields.title_help") },
        {
            key: "count",
            kind: "range",
            label: key("cat_collection", "fields.count"),
            group: "content",
            min: 4,
            max: 16,
            step: 1,
            default: 12,
        },
        ...dividerFields,
    ],
    hints: [emptyWhen("cat_collection", "collection", (s) => !s.collection)],
});

/** A heading, a paragraph and an optional link: buying advice, a size note, a seasonal message. */
export const CAT_TEXT = anywhere("cat_text", {
    pages: [PAGE, CONTENT_PAGE],
    zones: ["landing", "above_grid", "main"],
    group: "content",
    icon: "Type",
    limits: { maxPerPage: 3, duplicable: true },
    settings: [
        {
            key: "title",
            kind: "text",
            label: key("cat_text", "fields.title"),
            group: "content",
            maxLength: 80,
            inline: true,
            default: null,
        },
        { key: "body", kind: "textarea", label: key("cat_text", "fields.body"), group: "content", maxLength: 400, default: null },
        { key: "link", kind: "link", label: key("cat_text", "fields.link"), group: "content", default: null },
        {
            key: "cta",
            kind: "text",
            label: key("cat_text", "fields.cta"),
            group: "content",
            maxLength: 30,
            default: null,
        },
        toneField("muted"),
        ...dividerFields,
    ],
    hints: [
        emptyWhen("cat_text", "body", (s) => isEmptyText(s.title) && isEmptyText(s.body)),
        ({ section }) =>
            section.settings.link && isEmptyText(section.settings.cta)
                ? {
                      id: "cta_missing",
                      level: "tip",
                      message: key("cat_text", "hints.cta"),
                      action: { kind: "open_field", field: "cta" },
                  }
                : null,
    ],
});

const LANDING_BUILT_IN = [CAT_SUBCATEGORIES, CAT_DEALS, CAT_PRICE_TILES, CAT_RANKED, CAT_NEWEST, CAT_FEATURED, CAT_SEE_ALL];

export const LISTING_SECTIONS: SectionDefinition[] = [...LANDING_BUILT_IN, CAT_BANNER, CAT_BANNERS, CAT_COLLECTION, CAT_TEXT];

/** The listing sorts a merchant may make the default (`default` = the shop's own order). */
export const LISTING_SORTS = ["default", "popularity", "newest", "price_asc", "price_desc", "discount"];

/** The card styles of a listing grid. */
export const LISTING_CARD_STYLES = ["standard", "dense", "list"];

export const LISTING_PAGE: PageDefinition = {
    key: PAGE,
    label: "composer.pages.listing",
    sample: "category",
    zones: [
        {
            key: "landing",
            label: "composer.zones.landing",
            locked: false,
            accepts: [...LANDING_BUILT_IN, CAT_BANNERS, CAT_COLLECTION, CAT_TEXT].map((s) => s.type),
            max: 16,
        },
        {
            key: "above_grid",
            label: "composer.zones.above_grid",
            locked: false,
            accepts: [CAT_BANNER, CAT_BANNERS, CAT_COLLECTION, CAT_TEXT].map((s) => s.type),
            max: 4,
        },
        { key: "grid", label: "composer.zones.grid", locked: true, accepts: [] },
    ],
    settings: [
        {
            key: "default_sort",
            kind: "select",
            label: "composer.fields.default_sort",
            help: "composer.sections.cat_common.fields.default_sort_help",
            group: "content",
            options: LISTING_SORTS.map((value) => ({ value, label: `composer.options.sort.${value}` })),
            default: "default",
        },
        {
            key: "card_style",
            kind: "segmented",
            label: "composer.fields.card_style",
            group: "appearance",
            options: LISTING_CARD_STYLES.map((value) => ({ value, label: `composer.options.card_style.${value}` })),
            default: "standard",
        },
    ],
    hints: [pageTooLong(12)],
    defaultComposition: () => ({
        zones: {
            landing: [
                instance("l_subcategories", CAT_SUBCATEGORIES),
                instance("l_deals", CAT_DEALS),
                instance("l_price_tiles", CAT_PRICE_TILES),
                instance("l_ranked", CAT_RANKED, { divider_before: "band", divider_after: "band" }),
                instance("l_newest", CAT_NEWEST),
                instance("l_featured", CAT_FEATURED),
                instance("l_see_all", CAT_SEE_ALL),
            ],
            above_grid: [],
        },
        settings: { default_sort: "default", card_style: "standard" },
    }),
};
