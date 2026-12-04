import type { FieldDefinition, TextField } from "../../core/fields";
import { type HintRule, pageTooLong, preferFirst } from "../../core/hints";
import type { PageDefinition, SectionDefinition } from "../../core/manifest";
import type { IconItem, LocalizedText } from "../../core/types";

import { defineSection, instance } from "./shared";

/**
 * The bazaar product page: a locked buy box (toolbar, breadcrumbs, gallery, deal strip, title,
 * variants, key features, services, buy box, sticky buy bar, purchase sheets, the desktop mini buy
 * box), then the `details` column (its order also drives the sticky in-page tabs) and the
 * full-width `rails` below it.
 *
 * PDP sections carry no divider settings: the page draws the band between details blocks itself
 * (every block but the first in its zone), and a rail draws its band only when it has products, so a
 * block with nothing to show for the current product leaves no empty band behind.
 */
const PAGE = "product";

const details = (name: string, spec: Partial<SectionDefinition> & Pick<SectionDefinition, "group" | "icon">) =>
    defineSection(name, { pages: [PAGE], zones: ["details"], settings: [], ...spec });
const rails = (name: string, spec: Partial<SectionDefinition> & Pick<SectionDefinition, "group" | "icon">) =>
    defineSection(name, { pages: [PAGE], zones: ["rails"], settings: [], ...spec });

/** Message key of a product section's own copy (`composer.sections.<name>.<path>`). */
const key = (name: string, path: string) => `composer.sections.${name}.${path}`;

/** An optional heading override: empty = the storefront's own heading for that block. */
function titleField(name: string, maxLength = 60): TextField {
    return {
        key: "title",
        kind: "text",
        label: "composer.sections.pdp_common.fields.title",
        help: "composer.sections.pdp_common.fields.title_help",
        group: "content",
        maxLength,
        inline: true,
        placeholder: key(name, "label"),
        default: null,
    };
}

function countField(min: number, max: number, fallback: number): FieldDefinition {
    return {
        key: "count",
        kind: "range",
        label: "composer.sections.pdp_common.fields.count",
        group: "content",
        min,
        max,
        step: 1,
        default: fallback,
    };
}

const toneField = (fallback: "default" | "muted" | "accent_soft"): FieldDefinition => ({
    key: "tone",
    kind: "tone",
    label: "composer.sections.pdp_common.fields.tone",
    group: "appearance",
    allowed: ["default", "muted", "accent_soft"],
    default: fallback,
});

/** The curated icons a badge / trust item may use (the storefront maps each to its lucide glyph). */
export const PDP_BADGE_ICONS = [
    "Truck",
    "ShieldCheck",
    "BadgeCheck",
    "RotateCcw",
    "Headset",
    "CreditCard",
    "Gift",
    "Clock",
    "Package",
    "Award",
    "Leaf",
    "Sparkles",
];

const isEmptyText = (value: unknown): boolean => {
    const text = value as LocalizedText | null | undefined;
    return !text || ((text.fa ?? "").trim() === "" && (text.en ?? "").trim() === "");
};

/** "This section is empty" with a one-click jump to the field that fills it. */
const emptyWhen =
    (name: string, field: string, empty: (settings: Record<string, unknown>) => boolean): HintRule =>
    ({ section }) =>
        empty(section.settings)
            ? { id: "empty", level: "warning", message: key(name, "hints.empty"), action: { kind: "open_field", field } }
            : null;

export const PDP_DESCRIPTION = details("pdp_description", {
    group: "content",
    icon: "FileText",
    limits: { maxPerPage: 1, required: true },
    settings: [
        {
            key: "collapsed_height",
            kind: "segmented",
            label: key("pdp_description", "fields.collapsed_height"),
            group: "appearance",
            options: ["short", "medium", "tall"].map((value) => ({
                value,
                label: key("pdp_description", `options.${value}`),
            })),
            default: "medium",
        },
    ],
    hints: [preferFirst(key("pdp_description", "hints.first"))],
});

export const PDP_SPECS = details("pdp_specs", {
    group: "content",
    icon: "ListTree",
    limits: { maxPerPage: 1, required: true },
    settings: [titleField("pdp_specs")],
});

export const PDP_REVIEWS = details("pdp_reviews", {
    group: "content",
    icon: "MessageSquareText",
    limits: { maxPerPage: 1, required: true },
    settings: [titleField("pdp_reviews")],
});

/** The shop's trust promises (delivery, payment, returns, support, originality), as in the footer. */
export const PDP_TRUST = defineSection("pdp_trust", {
    pages: [PAGE],
    zones: ["details", "rails"],
    group: "trust",
    icon: "ShieldCheck",
    settings: [titleField("pdp_trust"), toneField("muted")],
});

/** Up to four merchant-written promises (icon + one line, optional detail). */
export const PDP_BADGES = details("pdp_badges", {
    group: "trust",
    icon: "BadgeCheck",
    settings: [
        titleField("pdp_badges"),
        {
            key: "items",
            kind: "icon_items",
            label: key("pdp_badges", "fields.items"),
            group: "content",
            max: 4,
            icons: PDP_BADGE_ICONS,
        },
        toneField("default"),
    ],
    hints: [
        emptyWhen("pdp_badges", "items", (s) => !Array.isArray(s.items) || s.items.length === 0),
        ({ section }) => {
            const items = (section.settings.items as IconItem[] | undefined) ?? [];
            return items.length > 0 && items.length < 3
                ? {
                      id: "few",
                      level: "tip",
                      message: key("pdp_badges", "hints.few"),
                      action: { kind: "open_field", field: "items" },
                  }
                : null;
        },
    ],
});

/** A short note under the buy box (care, warranty terms, "ships in 48 hours"). Plain text only. */
export const PDP_NOTE = details("pdp_note", {
    group: "content",
    icon: "StickyNote",
    limits: { maxPerPage: 3, duplicable: true },
    settings: [
        { ...titleField("pdp_note"), placeholder: key("pdp_note", "fields.title_placeholder") },
        {
            key: "body",
            kind: "textarea",
            label: key("pdp_note", "fields.body"),
            group: "content",
            maxLength: 400,
            default: null,
        },
        toneField("muted"),
    ],
    hints: [emptyWhen("pdp_note", "body", (s) => isEmptyText(s.body))],
});

/**
 * Similar items (`docs/recommendations-reference.md`, W1, W2): the product's similar list (merchant picks,
 * then behaviour blended with catalog similarity; else the same category by popularity under its own
 * title). `source: also_viewed` shows "Shoppers who viewed this also viewed" instead (gated co-views
 * only); a page may hold one of each.
 */
export const PDP_RELATED = rails("pdp_related", {
    group: "products",
    icon: "Layers",
    limits: { maxPerPage: 2, duplicable: true },
    settings: [
        titleField("pdp_related"),
        {
            key: "source",
            kind: "select",
            label: key("pdp_related", "fields.source"),
            help: key("pdp_related", "fields.source_help"),
            group: "content",
            options: [
                { value: "auto", label: key("pdp_related", "options.auto") },
                { value: "also_viewed", label: key("pdp_related", "options.also_viewed") },
            ],
            default: "auto",
        },
        countField(4, 12, 12),
    ],
});

/**
 * Goes well with this / Frequently bought together (`docs/recommendations-reference.md`, W3): the merchant's
 * cross-sells, then products bought or carted together. Never padded: it hides below 2 items.
 */
export const PDP_BOUGHT_TOGETHER = rails("pdp_bought_together", {
    group: "products",
    icon: "Package",
    settings: [titleField("pdp_bought_together"), countField(2, 8, 4)],
});

export const PDP_MORE_FROM_BRAND = rails("pdp_more_from_brand", {
    group: "products",
    icon: "Award",
    settings: [titleField("pdp_more_from_brand"), countField(4, 12, 12)],
});

export const PDP_RECENTLY_VIEWED = rails("pdp_recently_viewed", {
    group: "products",
    icon: "History",
    settings: [titleField("pdp_recently_viewed")],
});

/** One chosen collection as a rail (the composable way to cross-sell a curated set). */
export const PDP_COLLECTION = rails("pdp_collection", {
    group: "products",
    icon: "LayoutList",
    limits: { maxPerPage: 3, duplicable: true },
    settings: [
        {
            key: "collection",
            kind: "collection",
            label: key("pdp_collection", "fields.collection"),
            group: "content",
            required: true,
        },
        { ...titleField("pdp_collection"), help: key("pdp_collection", "fields.title_help") },
        countField(4, 16, 12),
    ],
    hints: [emptyWhen("pdp_collection", "collection", (s) => !s.collection)],
});

export const PRODUCT_SECTIONS: SectionDefinition[] = [
    PDP_DESCRIPTION,
    PDP_SPECS,
    PDP_REVIEWS,
    PDP_TRUST,
    PDP_BADGES,
    PDP_NOTE,
    PDP_RELATED,
    PDP_BOUGHT_TOGETHER,
    PDP_MORE_FROM_BRAND,
    PDP_RECENTLY_VIEWED,
    PDP_COLLECTION,
];

/** The `details` sections that get an entry in the sticky in-page tabs (anchor ids are the web's). */
export const PDP_NAV_TYPES = [PDP_DESCRIPTION, PDP_SPECS, PDP_REVIEWS].map((s) => s.type);

export const PRODUCT_PAGE: PageDefinition = {
    key: PAGE,
    label: "composer.pages.product",
    sample: "product",
    zones: [
        { key: "buy_box", label: "composer.zones.buy_box", locked: true, accepts: [] },
        {
            key: "details",
            label: "composer.zones.details",
            locked: false,
            accepts: [PDP_DESCRIPTION, PDP_SPECS, PDP_REVIEWS, PDP_TRUST, PDP_BADGES, PDP_NOTE].map((s) => s.type),
            max: 10,
        },
        {
            key: "rails",
            label: "composer.zones.rails",
            locked: false,
            accepts: [PDP_RELATED, PDP_BOUGHT_TOGETHER, PDP_MORE_FROM_BRAND, PDP_RECENTLY_VIEWED, PDP_COLLECTION, PDP_TRUST].map(
                (s) => s.type,
            ),
            max: 8,
        },
    ],
    settings: [
        {
            key: "key_features",
            kind: "toggle",
            label: "composer.sections.pdp_page.fields.key_features",
            help: "composer.sections.pdp_page.fields.key_features_help",
            group: "content",
            default: true,
        },
    ],
    hints: [pageTooLong(12)],
    defaultComposition: () => ({
        zones: {
            details: [
                instance("p_description", PDP_DESCRIPTION),
                instance("p_specs", PDP_SPECS),
                instance("p_reviews", PDP_REVIEWS),
            ],
            rails: [
                instance("p_related", PDP_RELATED),
                instance("p_goes_with", PDP_BOUGHT_TOGETHER),
                instance("p_more_brand", PDP_MORE_FROM_BRAND),
                instance("p_recent", PDP_RECENTLY_VIEWED),
            ],
        },
        settings: { key_features: true },
    }),
};
