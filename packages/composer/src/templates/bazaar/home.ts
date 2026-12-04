import type { FieldDefinition, IconItemsField, RangeField, TextField } from "../../core/fields";
import { type HintRule, pageTooLong } from "../../core/hints";
import { CONTENT_PAGE, type PageDefinition, type SectionDefinition, type SectionPreset } from "../../core/manifest";
import type { IconItem, LocalizedText, MessageKey, SectionInstance, Tone } from "../../core/types";

import { BANNER_PAIR, BANNER_SECTIONS, HERO, PROMO_TILES } from "./banners";
import { defineSection, dividerFields, instance } from "./shared";

/**
 * The bazaar home's section catalogue. Every block the hand-written home rendered is one section
 * type, and the default composition below is that home's exact order (including the full-width bands
 * between blocks), so a shop that never opens the Composer renders exactly as before. Banner sections
 * live in `banners.ts`.
 *
 * Every setting's default is today's behaviour: a title left empty (`null`) shows the template's own
 * localized title, counts default to what the hand-written home showed. Data still comes from the
 * admin-managed sources (catalog, deals, collections, brands); a section only points at them.
 *
 * The gallery-only types at the end (`collection_rail`, `category_rail`, `category_spotlight`,
 * `story`, `service_badges`) never appear in the default composition. `collection_rail` and
 * `service_badges` are shared types: their `pages` / `zones` already name the product and listing
 * zones they are meant for, so those pages only list them in their zones' `accepts`.
 */

/** Message keys of the home catalogue's own copy (`messages/composer/<locale>/sections-home.json` → `kit`). */
const kit = (part: string): MessageKey => `composer.sections.kit.${part}`;
const field = (name: string): MessageKey => kit(`fields.${name}`);
const option = (group: string, value: string): MessageKey => kit(`options.${group}.${value}`);
const hint = (name: string): MessageKey => kit(`hints.${name}`);
/**
 * "This section shows nothing until …" copy: the editor's hint AND the canvas placeholder of the
 * empty section read the same key, so the merchant meets one sentence for one problem.
 */
const empty = (reason: string): MessageKey => kit(`empty.${reason}`);
const preset = (section: string, key: string): MessageKey => `composer.sections.${section}.presets.${key}`;

/** Hard caps for the home's titles (a rail title is one line on a phone). */
export const HOME_TITLE_MAX = 60;
export const HOME_SUBTITLE_MAX = 80;
export const STORY_BODY_MAX = 400;
export const STORY_CTA_MAX = 30;

/** A rail / block title: empty shows the template's own title; editable in place on the canvas. */
const title = (key = "title", label: MessageKey = field("title")): TextField => ({
    key,
    kind: "text",
    label,
    help: field("title_help"),
    group: "content",
    maxLength: HOME_TITLE_MAX,
    inline: true,
    default: null,
});

const count = (min: number, max: number, defaultValue: number, step = 1): RangeField => ({
    key: "count",
    kind: "range",
    label: field("count"),
    group: "content",
    min,
    max,
    step,
    default: defaultValue,
});

/** Rail card look: `plain` (today's lower rails) or `boxed` (a bordered tile on desktop). */
const cardField = (defaultValue: "plain" | "boxed"): FieldDefinition => ({
    key: "card",
    kind: "segmented",
    label: field("card"),
    group: "appearance",
    options: [
        { value: "plain", label: option("card", "plain") },
        { value: "boxed", label: option("card", "boxed") },
    ],
    default: defaultValue,
});

/** Background tones a content block may pick from the theme (never a free colour). */
const toneField = (allowed: Tone[], defaultValue: Tone): FieldDefinition => ({
    key: "tone",
    kind: "tone",
    label: field("tone"),
    group: "appearance",
    allowed,
    default: defaultValue,
});

/** The curated icons a promise badge may use (lucide names; the storefront maps each to its glyph). */
export const SERVICE_BADGE_ICONS = [
    "Truck",
    "ShieldCheck",
    "BadgeCheck",
    "RotateCcw",
    "Headset",
    "CreditCard",
    "Wallet",
    "Gift",
    "Clock",
    "MapPin",
    "PackageCheck",
    "Store",
] as const;

/* -------------------------------------------------------------------------------------------------
 * Hint rules (editor only, never block anything)
 * -----------------------------------------------------------------------------------------------*/

const isVisible = (section: SectionInstance) => !(section.hidden?.mobile && section.hidden?.desktop);

/** A required picker (collection, category, image) left empty: "pick a collection" with a jump to the field. */
export const pickerEmpty =
    (key: string, message: MessageKey): HintRule =>
    ({ section }) =>
        section.settings[key] === null || section.settings[key] === undefined
            ? { id: `empty_${key}`, level: "warning", message, action: { kind: "open_field", field: key } }
            : null;

/** A section that reads best at the end of the page (the trust strip closes the page). */
export const preferLast =
    (message: MessageKey): HintRule =>
    ({ index, sections }) =>
        sections.slice(index + 1).some(isVisible) ? { id: "prefer_last", level: "tip", message } : null;

/** A section that works best near the top (its job is to catch the eye before the shopper scrolls). */
export const preferTop =
    (within: number, message: MessageKey): HintRule =>
    ({ index, sections }) =>
        sections.slice(0, index).filter(isVisible).length >= within
            ? { id: "prefer_top", level: "tip", message, params: { within } }
            : null;

/** The same collection / category picked by two sections of this type on the page. */
export const samePickTwice =
    (key: string, message: MessageKey): HintRule =>
    ({ section, sections }) => {
        const picked = (section.settings[key] as { id?: number } | null | undefined)?.id;
        if (picked === undefined) return null;
        const earlier = sections.find(
            (other) =>
                other.id !== section.id &&
                other.type === section.type &&
                (other.settings[key] as { id?: number } | null | undefined)?.id === picked,
        );
        return earlier && sections.indexOf(earlier) < sections.indexOf(section)
            ? { id: `duplicate_${key}`, level: "warning", message, action: { kind: "open_field", field: key } }
            : null;
    };

/** Two sections of the same type back to back read as one long block. */
export const notBackToBack =
    (message: MessageKey): HintRule =>
    ({ index, section, sections }) => {
        const previous = sections.slice(0, index).filter(isVisible).at(-1);
        return previous && previous.type === section.type ? { id: "back_to_back", level: "tip", message } : null;
    };

/** A picked collection the shop has emptied (the rail would show nothing to shoppers). */
const collectionHasProducts: HintRule = ({ section, refs }) => {
    const id = (section.settings.collection as { id?: number } | null | undefined)?.id;
    if (id === undefined) return null;
    return refs.collectionEmpty(id) === true
        ? {
              id: "collection_empty",
              level: "warning",
              message: hint("collection_empty"),
              action: { kind: "open_field", field: "collection" },
          }
        : null;
};

/** Fewer than three promises look unfinished; none at all renders nothing. */
const badgesCount: HintRule = ({ section }) => {
    const items = Array.isArray(section.settings.items) ? section.settings.items.length : 0;
    if (items === 0) {
        return {
            id: "badges_empty",
            level: "warning",
            message: empty("badges_empty"),
            action: { kind: "open_field", field: "items" },
        };
    }
    return items < 3
        ? {
              id: "badges_few",
              level: "tip",
              message: hint("badges_few"),
              params: { min: 3 },
              action: { kind: "open_field", field: "items" },
          }
        : null;
};

const hasText = (value: unknown): boolean => {
    const text = value as LocalizedText | null | undefined;
    return Boolean(text && (text.fa?.trim() || text.en?.trim()));
};

/** Nothing in the story yet: the canvas shows its empty outline, and the editor asks for both at once. */
const storyBlank = (settings: Record<string, unknown>): boolean =>
    !settings.image && !hasText(settings.title) && !hasText(settings.body);

/**
 * A story needs an image and words, and a button needs somewhere to go. A blank story is one
 * problem ("add an image and a few words"), never an image warning and a title warning at once.
 */
const storyComplete: HintRule = ({ section }) => {
    const settings = section.settings;
    if (storyBlank(settings)) {
        return {
            id: "story_empty",
            level: "warning",
            message: empty("story_empty"),
            action: { kind: "open_field", field: "image" },
        };
    }
    if (!settings.image) {
        return {
            id: "empty_image",
            level: "warning",
            message: hint("pick_image"),
            action: { kind: "open_field", field: "image" },
        };
    }
    if (!hasText(settings.title)) {
        return {
            id: "story_title",
            level: "warning",
            message: hint("story_title"),
            action: { kind: "open_field", field: "title" },
        };
    }
    if (hasText(settings.cta) && !settings.link) {
        return {
            id: "story_cta_link",
            level: "warning",
            message: hint("story_cta_link"),
            action: { kind: "open_field", field: "link" },
        };
    }
    return null;
};

/* -------------------------------------------------------------------------------------------------
 * Today's home blocks
 * -----------------------------------------------------------------------------------------------*/

const home = (name: string, spec: Partial<SectionDefinition> & Pick<SectionDefinition, "group" | "icon">) =>
    defineSection(name, { pages: ["home"], zones: ["main"], ...spec });

/** One gallery preset per look, labelled `composer.sections.<name>.presets.<key>`. */
const presets = (name: string, entries: Record<string, Record<string, unknown>>): SectionPreset[] =>
    Object.entries(entries).map(([key, settings]) => ({ key, label: preset(name, key), settings }));

export const PROMO_STRIP = home("promo_strip", {
    group: "navigation",
    icon: "BadgePercent",
    settings: [
        {
            key: "style",
            kind: "segmented",
            label: field("style"),
            group: "appearance",
            options: [
                { value: "deal", label: option("strip_style", "deal") },
                { value: "accent_soft", label: option("strip_style", "accent_soft") },
                { value: "muted", label: option("strip_style", "muted") },
            ],
            default: "deal",
        },
        ...dividerFields,
    ],
    presets: presets("promo_strip", { deal: { style: "deal" }, soft: { style: "accent_soft" } }),
    hints: [preferTop(4, hint("strip_top"))],
});

export const SHORTCUTS = home("shortcuts", {
    group: "navigation",
    icon: "LayoutGrid",
    settings: [
        {
            key: "account_links",
            kind: "toggle",
            label: field("account_links"),
            help: field("account_links_help"),
            group: "content",
            default: true,
        },
        ...dividerFields,
    ],
    hints: [preferTop(4, hint("shortcuts_top"))],
});

export const DEALS_RAIL = home("deals_rail", {
    pages: ["home", CONTENT_PAGE],
    group: "products",
    icon: "Timer",
    settings: [
        title(),
        count(4, 16, 16),
        { key: "countdown", kind: "toggle", label: field("countdown"), group: "content", default: true },
        /**
         * Personal mode ("Deals for you", `docs/recommendations-reference.md`, W8, D12): for a shopper with
         * enough browsing evidence the band re-ranks its own deals around what they viewed, under the
         * platform's tested title. Default on; it reaches a shop only through the platform rollout and
         * the shop's own settings switch, and the merchant's choice here always wins.
         */
        {
            key: "personalize",
            kind: "toggle",
            label: field("personalize"),
            help: field("personalize_help"),
            group: "content",
            default: true,
        },
        ...dividerFields,
    ],
    hints: [preferTop(6, hint("deals_top"))],
});

export const OFFER_GRIDS = home("offer_grids", {
    group: "products",
    icon: "Grid2x2",
    settings: [
        {
            key: "max_grids",
            kind: "range",
            label: field("max_grids"),
            group: "content",
            min: 1,
            max: 4,
            step: 1,
            default: 4,
        },
        /**
         * Personal mode (`docs/recommendations-reference.md`, W5, W6, W8 card; D13): for a shopper with
         * browsing evidence the cards become "{category} picks for you" (sub-category or product
         * tiles), "Keep shopping for {category}" and one "Deals for you" card. Default on; it reaches
         * a shop only through the platform rollout and the shop's own switch. Leftover slots keep
         * today's cards, so the section never changes size.
         */
        {
            key: "personalize",
            kind: "toggle",
            label: field("personalize"),
            help: field("personalize_cards_help"),
            group: "content",
            default: true,
        },
        {
            key: "keep_shopping",
            kind: "toggle",
            label: field("keep_shopping"),
            help: field("keep_shopping_help"),
            group: "content",
            default: true,
        },
        {
            key: "deals_card",
            kind: "toggle",
            label: field("deals_card"),
            help: field("deals_card_help"),
            group: "content",
            default: true,
        },
        /**
         * Phase 2 (`docs/recommendations-reference.md`, W7, D13): at most one "{category} under {price}" card,
         * only where the category's prices really spread; the threshold is the merchant's (per category,
         * in the admin) or the category's median, never the shopper's price level.
         */
        {
            key: "price_band",
            kind: "toggle",
            label: field("price_band"),
            help: field("price_band_help"),
            group: "content",
            default: true,
        },
        ...dividerFields,
    ],
});

export const CATEGORY_TILES = home("category_tiles", {
    group: "navigation",
    icon: "Shapes",
    settings: [title(), count(4, 16, 8, 4), ...dividerFields],
    presets: presets("category_tiles", { one_row: { count: 8 }, two_rows: { count: 16 } }),
});

/**
 * Best sellers (W15) or, with `rank: trending`, "Trending this week" (W16, `docs/recommendations-reference.md`):
 * the fastest-rising items with 3+ distinct visitors; a shop without enough of them shows its
 * best sellers under their own honest title. Each rank has its own default title.
 */
export const BEST_SELLERS = home("best_sellers", {
    pages: ["home", CONTENT_PAGE],
    group: "products",
    icon: "Trophy",
    settings: [
        title(),
        count(3, 9, 9, 3),
        {
            key: "rank",
            kind: "select",
            label: field("rank"),
            help: field("rank_help"),
            group: "content",
            options: [
                { value: "best_selling", label: option("rank", "best_selling") },
                { value: "trending", label: option("rank", "trending") },
            ],
            default: "best_selling",
        },
        ...dividerFields,
    ],
});

export const CATEGORY_RAILS = home("category_rails", {
    group: "products",
    icon: "Rows3",
    settings: [
        {
            key: "max_rails",
            kind: "range",
            label: field("max_rails"),
            group: "content",
            min: 1,
            max: 6,
            step: 1,
            default: 3,
        },
        cardField("boxed"),
        ...dividerFields,
    ],
});

export const HOME_COLLECTIONS = home("home_collections", {
    group: "products",
    icon: "ThumbsUp",
    settings: [title("featured_title", field("featured_title")), ...dividerFields],
});

export const TOP_RATED = home("top_rated", {
    pages: ["home", CONTENT_PAGE],
    group: "products",
    icon: "Star",
    settings: [
        title(),
        {
            key: "min_rating",
            kind: "select",
            label: field("min_rating"),
            group: "content",
            options: [
                { value: "any", label: option("min_rating", "any") },
                { value: "4", label: option("min_rating", "four") },
                { value: "4.5", label: option("min_rating", "four_half") },
            ],
            default: "any",
        },
        ...dividerFields,
    ],
});

export const BRANDS = home("brands", {
    pages: ["home", CONTENT_PAGE],
    group: "navigation",
    icon: "Award",
    settings: [
        title(),
        { key: "logos_only", kind: "toggle", label: field("logos_only"), group: "content", default: false },
        ...dividerFields,
    ],
});

export const NEWEST_RAIL = home("newest_rail", {
    pages: ["home", CONTENT_PAGE],
    group: "products",
    icon: "Sparkles",
    settings: [title(), count(4, 12, 12), ...dividerFields],
});

export const RECENTLY_VIEWED = home("recently_viewed", {
    group: "products",
    icon: "History",
    settings: [
        title(),
        {
            key: "subtitle",
            kind: "text",
            label: field("subtitle"),
            help: field("title_help"),
            group: "content",
            maxLength: HOME_SUBTITLE_MAX,
            inline: true,
            default: null,
        },
        ...dividerFields,
    ],
});

export const TRUST_STRIP = home("trust_strip", {
    pages: ["home", CONTENT_PAGE],
    group: "trust",
    icon: "ShieldCheck",
    position: "last",
    settings: [toneField(["muted", "default", "accent_soft"], "muted"), ...dividerFields],
    hints: [preferLast(hint("trust_last"))],
});

/* -------------------------------------------------------------------------------------------------
 * Gallery-only types (not in the default composition)
 * -----------------------------------------------------------------------------------------------*/

/** One chosen collection as a rail: the composable way to feature a collection. Shared with product + listing. */
export const COLLECTION_RAIL = defineSection("collection_rail", {
    pages: ["home", "product", "listing", CONTENT_PAGE],
    zones: ["main", "rails", "landing", "above_grid"],
    group: "products",
    icon: "LibraryBig",
    limits: { maxPerPage: 4, duplicable: true },
    settings: [
        { key: "collection", kind: "collection", label: field("collection"), group: "content", required: true },
        title(),
        count(4, 16, 12),
        cardField("plain"),
        ...dividerFields,
    ],
    presets: presets("collection_rail", { plain: { card: "plain" }, boxed: { card: "boxed" } }),
    hints: [
        pickerEmpty("collection", empty("pick_collection")),
        collectionHasProducts,
        samePickTwice("collection", hint("same_collection")),
    ],
});

/**
 * "Related to items you viewed" (`docs/recommendations-reference.md`, W9): a personal rail from the
 * shopper's newest views and their neighbours, over a public fallback rail (best sellers or new
 * arrivals) under the fallback's own title. Gallery-only until its holdout read is positive. Phase 2
 * sources: `trending_categories` ("Popular in your categories", W10) and `picked` ("Picked for you",
 * W11) turn personal only once the shop's offline harness shows them beating the category cards and
 * Related to your views; until then the section shows its public fallback rail.
 */
export const FOR_YOU_RAIL = home("for_you_rail", {
    group: "products",
    icon: "Sparkles",
    limits: { maxPerPage: 1 },
    settings: [
        {
            key: "source",
            kind: "select",
            label: field("for_you_source"),
            group: "content",
            options: [
                { value: "browsing", label: option("for_you_source", "browsing") },
                { value: "trending_categories", label: option("for_you_source", "trending_categories") },
                { value: "picked", label: option("for_you_source", "picked") },
            ],
            default: "browsing",
        },
        title(),
        count(6, 24, 12),
        {
            key: "fallback",
            kind: "select",
            label: field("for_you_fallback"),
            help: field("for_you_fallback_help"),
            group: "content",
            options: [
                { value: "best_selling", label: option("for_you_fallback", "best_selling") },
                { value: "newest", label: option("for_you_fallback", "newest") },
            ],
            default: "best_selling",
        },
        cardField("plain"),
        ...dividerFields,
    ],
});

/** One chosen category's products (popular, newest or best discounts first). */
export const CATEGORY_RAIL = home("category_rail", {
    pages: ["home", CONTENT_PAGE],
    group: "products",
    icon: "FolderOpen",
    limits: { maxPerPage: 6, duplicable: true },
    settings: [
        { key: "category", kind: "category", label: field("category"), group: "content", required: true },
        title(),
        {
            key: "sort",
            kind: "select",
            label: field("sort"),
            group: "content",
            options: [
                { value: "popularity", label: option("sort", "popularity") },
                { value: "trending", label: option("sort", "trending") },
                { value: "newest", label: option("sort", "newest") },
                { value: "discount", label: option("sort", "discount") },
            ],
            default: "popularity",
        },
        count(4, 16, 12),
        cardField("boxed"),
        ...dividerFields,
    ],
    presets: presets("category_rail", {
        popular: { sort: "popularity" },
        newest: { sort: "newest" },
        discount: { sort: "discount" },
    }),
    hints: [pickerEmpty("category", empty("pick_category")), samePickTwice("category", hint("same_category"))],
});

/** A category stage: its name, its sub-categories as chips, and four of its products. */
export const CATEGORY_SPOTLIGHT = home("category_spotlight", {
    pages: ["home", CONTENT_PAGE],
    group: "navigation",
    icon: "Focus",
    limits: { maxPerPage: 3, duplicable: true },
    settings: [
        { key: "category", kind: "category", label: field("category"), group: "content", required: true },
        title(),
        { key: "subcategories", kind: "toggle", label: field("subcategories"), group: "content", default: true },
        toneField(["accent_soft", "muted", "default"], "accent_soft"),
        ...dividerFields,
    ],
    presets: presets("category_spotlight", { soft: { tone: "accent_soft" }, muted: { tone: "muted" } }),
    hints: [
        pickerEmpty("category", empty("pick_category")),
        samePickTwice("category", hint("same_category")),
        notBackToBack(hint("spotlight_back_to_back")),
    ],
});

/** Text + image with a strict layout: the image beside the words on desktop, above them on phones. */
export const STORY = home("story", {
    pages: ["home", CONTENT_PAGE],
    group: "content",
    icon: "Newspaper",
    limits: { maxPerPage: 4, duplicable: true },
    settings: [
        { key: "image", kind: "image", label: field("image"), group: "content", aspect: { desktop: [1200, 900] } },
        title(),
        {
            key: "body",
            kind: "textarea",
            label: field("body"),
            group: "content",
            maxLength: STORY_BODY_MAX,
            default: null,
        },
        {
            key: "cta",
            kind: "text",
            label: field("cta"),
            group: "content",
            maxLength: STORY_CTA_MAX,
            inline: true,
            default: null,
        },
        { key: "link", kind: "link", label: field("link"), group: "content", default: null },
        {
            key: "layout",
            kind: "segmented",
            label: field("layout"),
            group: "appearance",
            options: [
                { value: "image_start", label: option("layout", "image_start") },
                { value: "image_end", label: option("layout", "image_end") },
            ],
            default: "image_start",
        },
        toneField(["default", "muted", "accent_soft"], "muted"),
        ...dividerFields,
    ],
    presets: presets("story", { image_start: { layout: "image_start" }, image_end: { layout: "image_end" } }),
    hints: [storyComplete, notBackToBack(hint("story_back_to_back"))],
});

const badge = (icon: string, fa: string, en: string, bodyFa: string, bodyEn: string): IconItem => ({
    icon,
    title: { fa, en },
    body: { fa: bodyFa, en: bodyEn },
});

const badgeItems: IconItemsField = {
    key: "items",
    kind: "icon_items",
    label: field("items"),
    group: "content",
    max: 4,
    icons: [...SERVICE_BADGE_ICONS],
};

/** The promise sets a new badges section starts from (the merchant edits the words). */
export const SERVICE_BADGE_PRESETS: Record<string, IconItem[]> = {
    shipping: [
        badge("Truck", "ارسال سریع", "Fast delivery", "به سراسر کشور", "Nationwide"),
        badge("ShieldCheck", "ضمانت اصالت", "Genuine goods", "کالای اصل", "Original products only"),
        badge("RotateCcw", "۷ روز بازگشت", "7-day returns", "بدون پرسش", "No questions asked"),
        badge("Headset", "پشتیبانی", "Support", "پاسخ‌گوی شما هستیم", "We are here to help"),
    ],
    payment: [
        badge("CreditCard", "پرداخت امن", "Secure payment", "درگاه بانکی معتبر", "Trusted bank gateways"),
        badge("Wallet", "پرداخت در محل", "Pay on delivery", "در شهرهای منتخب", "In selected cities"),
        badge("Gift", "بسته‌بندی هدیه", "Gift wrapping", "برای سفارش‌های ویژه", "For special orders"),
    ],
};

/** Three or four promises ("fast delivery", "genuine goods") with an icon each. Shared with product + listing. */
export const SERVICE_BADGES = defineSection("service_badges", {
    pages: ["home", "product", "listing", CONTENT_PAGE],
    zones: ["main", "details", "landing", "above_grid"],
    group: "trust",
    icon: "BadgeCheck",
    limits: { maxPerPage: 2, duplicable: true },
    settings: [badgeItems, toneField(["muted", "default", "accent_soft"], "muted"), ...dividerFields],
    presets: presets("service_badges", {
        shipping: { items: SERVICE_BADGE_PRESETS.shipping },
        payment: { items: SERVICE_BADGE_PRESETS.payment },
    }),
    hints: [badgesCount],
});

/** Today's home blocks (the default composition's non-banner types), in render order. */
export const HOME_CLASSIC_SECTIONS: SectionDefinition[] = [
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

/** The gallery-only types the home adds (two of them shared with the product and listing pages). */
export const HOME_NEW_SECTIONS: SectionDefinition[] = [
    COLLECTION_RAIL,
    CATEGORY_RAIL,
    CATEGORY_SPOTLIGHT,
    STORY,
    SERVICE_BADGES,
    FOR_YOU_RAIL,
];

/** Every non-banner section type the home catalogue registers. */
export const HOME_SECTIONS: SectionDefinition[] = [...HOME_CLASSIC_SECTIONS, ...HOME_NEW_SECTIONS];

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
    ],
    settings: [],
    hints: [pageTooLong(20)],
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
