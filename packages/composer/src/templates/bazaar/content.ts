import type { FaqItemsField, RichTextField } from "../../core/fields";
import type { HintRule } from "../../core/hints";
import { CONTENT_PAGE, type SectionDefinition } from "../../core/manifest";
import type { LocalizedRich } from "../../core/rich";

import { IMAGE_BANNER } from "./banners";
import {
    BEST_SELLERS,
    BRANDS,
    CATEGORY_RAIL,
    CATEGORY_SPOTLIGHT,
    COLLECTION_RAIL,
    DEALS_RAIL,
    NEWEST_RAIL,
    SERVICE_BADGES,
    STORY,
    TOP_RATED,
    TRUST_STRIP,
} from "./home";
import { CAT_TEXT } from "./listing";
import { defineSection, widthField } from "./shared";

/**
 * The bazaar content page: what a merchant's own pages (About, Contact, FAQ, the policies, landing
 * pages) are built from. One `main` zone of content sections, then the site-wide footer every page
 * shows. The new sections live here; a curated set of existing sections is reused (their own
 * definitions list `content` in `pages` and `main` in `zones`; the validator checks both).
 */

/** Message key of a content section's own copy (`composer.sections.<name>.<path>`). */
const key = (name: string, path: string) => `composer.sections.${name}.${path}`;

const content = (name: string, spec: Partial<SectionDefinition> & Pick<SectionDefinition, "group" | "icon">) =>
    defineSection(name, { pages: [CONTENT_PAGE], zones: ["main"], ...spec });

const emptyHint =
    (name: string, field: string, empty: (settings: Record<string, unknown>) => boolean): HintRule =>
    ({ section }) =>
        empty(section.settings)
            ? { id: "empty", level: "warning", message: key(name, "hints.empty"), action: { kind: "open_field", field } }
            : null;

/** Caps of the content page's own text kinds. */
export const PAGE_HEADING_TITLE_MAX = 120;
export const PAGE_HEADING_INTRO_MAX = 400;
export const FAQ_TITLE_MAX = 80;
export const CONTACT_NOTE_MAX = 400;

/** The page title (empty = the page's own title), an intro, alignment and an optional "last updated". */
export const PAGE_HEADING = content("page_heading", {
    group: "content",
    icon: "Heading",
    position: "first",
    limits: { maxPerPage: 1 },
    settings: [
        {
            key: "title",
            kind: "text",
            label: key("page_heading", "fields.title"),
            help: key("page_heading", "fields.title_help"),
            group: "content",
            maxLength: PAGE_HEADING_TITLE_MAX,
            inline: true,
            fallbackPageTitle: true,
            default: null,
        },
        {
            key: "intro",
            kind: "textarea",
            label: key("page_heading", "fields.intro"),
            group: "content",
            maxLength: PAGE_HEADING_INTRO_MAX,
            default: null,
        },
        {
            key: "align",
            kind: "segmented",
            label: key("page_heading", "fields.align"),
            group: "appearance",
            options: [
                { value: "start", label: key("page_heading", "options.align.start"), icon: "AlignStart" },
                { value: "center", label: key("page_heading", "options.align.center"), icon: "AlignCenter" },
            ],
            default: "start",
            preview: "attribute",
        },
        {
            key: "show_updated",
            kind: "toggle",
            label: key("page_heading", "fields.show_updated"),
            help: key("page_heading", "fields.show_updated_help"),
            group: "content",
            default: false,
        },
    ],
});

const richBody: RichTextField = {
    key: "body",
    kind: "rich_text",
    label: key("rich_text", "fields.body"),
    group: "content",
    maxBlocks: 200,
    maxChars: 20_000,
};

/** Formatted text (headings, paragraphs, lists, quotes, links): the workhorse of policy pages. */
export const RICH_TEXT = content("rich_text", {
    group: "content",
    icon: "Text",
    limits: { maxPerPage: 20, duplicable: true },
    settings: [
        richBody,
        {
            key: "toc",
            kind: "toggle",
            label: key("rich_text", "fields.toc"),
            help: key("rich_text", "fields.toc_help"),
            group: "content",
            default: false,
        },
        widthField,
    ],
    hints: [
        emptyHint("rich_text", "body", (settings) => {
            const body = settings.body as LocalizedRich | null | undefined;
            return !body || (!body.fa?.blocks.length && !body.en?.blocks.length);
        }),
    ],
});

const faqItems: FaqItemsField = {
    key: "items",
    kind: "faq_items",
    label: key("faq", "fields.items"),
    group: "content",
    max: 40,
    maxAnswerNewlines: 20,
};

/** Questions and answers in an accordion (and `FAQPage` structured data). */
export const FAQ = content("faq", {
    group: "content",
    icon: "CircleHelp",
    limits: { maxPerPage: 10, duplicable: true },
    settings: [
        {
            key: "title",
            kind: "text",
            label: key("faq", "fields.title"),
            group: "content",
            maxLength: FAQ_TITLE_MAX,
            inline: true,
            default: null,
        },
        faqItems,
        { key: "open_first", kind: "toggle", label: key("faq", "fields.open_first"), group: "appearance", default: false },
    ],
    hints: [emptyHint("faq", "items", (settings) => !Array.isArray(settings.items) || settings.items.length === 0)],
});

/**
 * The shop's contact details. One source of truth: phones, email, hours and social profiles come
 * from the site footer's `footer_contact` / `footer_social`, the address and postcode from the
 * shop's General settings (`business_address` on the page payload); this section only chooses what
 * to show, plus its own note and an optional map link and image (no embeds).
 */
export const CONTACT_DETAILS = content("contact_details", {
    group: "trust",
    icon: "Contact",
    limits: { maxPerPage: 1 },
    settings: [
        {
            key: "title",
            kind: "text",
            label: key("contact_details", "fields.title"),
            group: "content",
            maxLength: FAQ_TITLE_MAX,
            inline: true,
            default: null,
        },
        {
            key: "show_phones",
            kind: "toggle",
            label: key("contact_details", "fields.show_phones"),
            group: "content",
            default: true,
        },
        {
            key: "show_email",
            kind: "toggle",
            label: key("contact_details", "fields.show_email"),
            group: "content",
            default: true,
        },
        {
            key: "show_address",
            kind: "toggle",
            label: key("contact_details", "fields.show_address"),
            group: "content",
            default: true,
        },
        {
            key: "show_hours",
            kind: "toggle",
            label: key("contact_details", "fields.show_hours"),
            group: "content",
            default: true,
        },
        {
            key: "show_social",
            kind: "toggle",
            label: key("contact_details", "fields.show_social"),
            group: "content",
            default: true,
        },
        {
            key: "note",
            kind: "textarea",
            label: key("contact_details", "fields.note"),
            help: key("contact_details", "fields.note_help"),
            group: "content",
            maxLength: CONTACT_NOTE_MAX,
            default: null,
        },
        { key: "map_link", kind: "link", label: key("contact_details", "fields.map_link"), group: "content", default: null },
        {
            key: "map_image",
            kind: "image",
            label: key("contact_details", "fields.map_image"),
            group: "content",
            aspect: { desktop: [1200, 600] },
        },
    ],
});

/** Breathing room between sections, with an optional rule. */
export const SPACER = content("spacer", {
    group: "content",
    icon: "SeparatorHorizontal",
    limits: { maxPerPage: 10, duplicable: true },
    settings: [
        {
            key: "size",
            kind: "segmented",
            label: key("spacer", "fields.size"),
            group: "appearance",
            options: [
                { value: "sm", label: key("spacer", "options.size.sm") },
                { value: "md", label: key("spacer", "options.size.md") },
                { value: "lg", label: key("spacer", "options.size.lg") },
            ],
            default: "md",
            preview: "attribute",
        },
        { key: "line", kind: "toggle", label: key("spacer", "fields.line"), group: "appearance", default: false },
    ],
});

/** The content page's own section types. */
export const CONTENT_SECTIONS: SectionDefinition[] = [PAGE_HEADING, RICH_TEXT, FAQ, CONTACT_DETAILS, SPACER];

/**
 * Existing bazaar sections a content page may also use. Not allowed: the home's banner sections
 * (`hero`, `promo_tiles`, `banner_pair`), product and category built-ins (they need a product or a category;
 * `cat_text` reads none, so it is reused) and footer blocks (site scope only).
 */
export const CONTENT_REUSED: SectionDefinition[] = [
    IMAGE_BANNER,
    STORY,
    CAT_TEXT,
    COLLECTION_RAIL,
    CATEGORY_RAIL,
    CATEGORY_SPOTLIGHT,
    SERVICE_BADGES,
    TRUST_STRIP,
    BRANDS,
    DEALS_RAIL,
    NEWEST_RAIL,
    BEST_SELLERS,
    TOP_RATED,
];

/** Every section type the content page's `main` zone accepts, new ones first. */
export const CONTENT_MAIN_ACCEPTS: string[] = [...CONTENT_SECTIONS, ...CONTENT_REUSED].map((definition) => definition.type);
