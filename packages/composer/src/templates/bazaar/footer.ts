import type { FieldDefinition, IconItemsField, LinkColumn } from "../../core/fields";
import type { HintRule } from "../../core/hints";
import { SITE_SCOPE, type SectionDefinition, type SiteDefinition, type ZoneDefinition } from "../../core/manifest";
import { SEAL_PROVIDERS } from "../../core/seals";
import { SOCIAL_NETWORKS } from "../../core/social";
import type { LocalizedText, MessageKey } from "../../core/types";

import { SERVICE_BADGE_ICONS } from "./home";
import { defineSection, instance } from "./shared";

/**
 * The bazaar footer: ONE site-wide region rendered on every page of the shop (`document.site`),
 * edited once in the Composer from any page. Its blocks are ordinary sections of the `footer` site
 * zone, so they are shown, hidden per device, reordered and edited like any other section. The
 * brand row (logo + back to top) and the copyright line are the template's own chrome around it.
 *
 * The default composition is the hand-written footer before the Composer: the promise row, the
 * three link columns (top categories, the shopper's account, shopping) and the shop's tagline. The
 * contact, social and seal blocks start empty and render nothing until the merchant fills them.
 */

const kit = (part: string): MessageKey => `composer.sections.footer.${part}`;
const field = (name: string): MessageKey => kit(`fields.${name}`);
const empty = (reason: string): MessageKey => kit(`empty.${reason}`);

/** Hard caps of the footer's own copy. */
export const FOOTER_TITLE_MAX = 60;
export const FOOTER_ABOUT_MAX = 1500;
export const FOOTER_MAX_COLUMNS = 5;
export const FOOTER_MAX_LINKS = 10;

const footerSection = (
    name: string,
    spec: Partial<Omit<SectionDefinition, "type" | "label" | "description">> & Pick<SectionDefinition, "group" | "icon">,
): SectionDefinition =>
    defineSection(name, {
        pages: [SITE_SCOPE],
        zones: ["footer"],
        thumbnail: `/composer/site/${name}.webp`,
        settings: [],
        ...spec,
    });

/** A block with nothing in it renders nothing for shoppers; the editor asks for the first value. */
const asksFor =
    (key: string, message: MessageKey, filled: (value: unknown) => boolean = nonEmptyList): HintRule =>
    ({ section }) =>
        filled(section.settings[key])
            ? null
            : { id: `empty_${key}`, level: "warning", message, action: { kind: "open_field", field: key } };

const nonEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length > 0;

/* -------------------------------------------------------------------------------------------------
 * Blocks
 * -----------------------------------------------------------------------------------------------*/

/** Support phones (tap to call), email, address and hours: the strip under the shop's logo. */
export const FOOTER_CONTACT = footerSection("footer_contact", {
    group: "trust",
    icon: "Headset",
    settings: [
        { key: "phones", kind: "phones", label: field("phones"), help: field("phones_help"), group: "content", max: 3 },
        { key: "email", kind: "email", label: field("email"), group: "content" },
        {
            key: "hours",
            kind: "text",
            label: field("hours"),
            help: field("hours_help"),
            group: "content",
            maxLength: 80,
            default: null,
        },
        { key: "address", kind: "textarea", label: field("address"), group: "content", maxLength: 200, default: null },
    ],
    hints: [
        ({ section }) => {
            const { phones, email, hours, address } = section.settings;
            const any =
                nonEmptyList(phones) ||
                Boolean(email) ||
                Boolean((hours as LocalizedText | null)?.fa) ||
                Boolean((address as LocalizedText | null)?.fa);
            return any
                ? null
                : {
                      id: "empty_contact",
                      level: "warning",
                      message: empty("contact"),
                      action: { kind: "open_field", field: "phones" },
                  };
        },
    ],
});

const promiseItems: IconItemsField = {
    key: "items",
    kind: "icon_items",
    label: field("promises"),
    help: field("promises_help"),
    group: "content",
    max: 6,
    icons: [...SERVICE_BADGE_ICONS],
};

/** The row of service promises. Left empty it shows the template's five shop-neutral promises. */
export const FOOTER_PROMISES = footerSection("footer_promises", {
    group: "trust",
    icon: "BadgeCheck",
    settings: [promiseItems],
});

/** A seeded link (the default columns); `label` keeps today's wording in both languages. */
const seeded = (id: string, link: LinkColumn["links"][number]["link"]): LinkColumn["links"][number] => ({ id, link });

/** The default columns: exactly the hand-written footer's three groups. */
export const DEFAULT_FOOTER_COLUMNS: LinkColumn[] = [
    {
        id: "fc_categories",
        title: { fa: "دسته‌بندی‌ها", en: "Categories" },
        source: "top_categories",
        links: [],
    },
    {
        id: "fc_account",
        title: { fa: "حساب کاربری", en: "Your account" },
        source: "links",
        links: [
            seeded("fl_orders", { v: 1, kind: "page", key: "orders", label: { fa: "سفارش‌ها", en: "Orders" } }),
            seeded("fl_lists", { v: 1, kind: "page", key: "wishlist", label: { fa: "لیست‌های من", en: "My lists" } }),
            seeded("fl_addresses", {
                v: 1,
                kind: "path",
                href: "/account/addresses",
                label: { fa: "آدرس‌ها", en: "Addresses" },
            }),
            seeded("fl_returns", { v: 1, kind: "path", href: "/account/returns", label: { fa: "مرجوعی‌ها", en: "Returns" } }),
        ],
    },
    {
        id: "fc_shopping",
        title: { fa: "راهنمای خرید", en: "Shopping" },
        source: "links",
        links: [
            seeded("fl_products", { v: 1, kind: "page", key: "products", label: { fa: "همه کالاها", en: "All products" } }),
            seeded("fl_deals", { v: 1, kind: "deals", label: { fa: "پیشنهادهای ویژه", en: "Special offers" } }),
            seeded("fl_cart", { v: 1, kind: "page", key: "cart", label: { fa: "سبد خرید", en: "Cart" } }),
            seeded("fl_categories", {
                v: 1,
                kind: "page",
                key: "categories",
                label: { fa: "همه دسته‌بندی‌ها", en: "All categories" },
            }),
        ],
    },
];

const columnsField: FieldDefinition = {
    key: "columns",
    kind: "link_columns",
    label: field("columns"),
    help: field("columns_help"),
    group: "content",
    maxColumns: FOOTER_MAX_COLUMNS,
    maxLinks: FOOTER_MAX_LINKS,
};

/** Link columns (accordions on phones). */
export const FOOTER_LINKS = footerSection("footer_links", {
    group: "navigation",
    icon: "Rows3",
    settings: [columnsField],
    hints: [asksFor("columns", empty("columns"))],
});

/** "Follow us": the shop's social and messenger profiles. */
export const FOOTER_SOCIAL = footerSection("footer_social", {
    group: "content",
    icon: "Share2",
    settings: [
        {
            key: "title",
            kind: "text",
            label: field("title"),
            help: field("title_help"),
            group: "content",
            maxLength: FOOTER_TITLE_MAX,
            inline: true,
            default: null,
        },
        {
            key: "links",
            kind: "social_links",
            label: field("social"),
            help: field("social_help"),
            group: "content",
            networks: [...SOCIAL_NETWORKS],
        },
    ],
    hints: [asksFor("links", empty("social"))],
});

/** "About the shop": a longer paragraph that folds behind "read more". Empty shows the tagline. */
export const FOOTER_ABOUT = footerSection("footer_about", {
    group: "content",
    icon: "Info",
    settings: [
        {
            key: "title",
            kind: "text",
            label: field("title"),
            help: field("about_title_help"),
            group: "content",
            maxLength: FOOTER_TITLE_MAX,
            inline: true,
            default: null,
        },
        {
            key: "body",
            kind: "textarea",
            label: field("about"),
            help: field("about_help"),
            group: "content",
            maxLength: FOOTER_ABOUT_MAX,
            long: true,
            default: null,
        },
    ],
});

/** Trust seals (eNamad, Samandehi, …): plain links to each provider's verification page. */
export const FOOTER_SEALS = footerSection("footer_seals", {
    group: "trust",
    icon: "ShieldCheck",
    settings: [
        {
            key: "seals",
            kind: "trust_seals",
            label: field("seals"),
            help: field("seals_help"),
            group: "content",
            providers: [...SEAL_PROVIDERS],
        },
    ],
    hints: [asksFor("seals", empty("seals"))],
});

export const FOOTER_SECTIONS: SectionDefinition[] = [
    FOOTER_CONTACT,
    FOOTER_PROMISES,
    FOOTER_LINKS,
    FOOTER_SOCIAL,
    FOOTER_ABOUT,
    FOOTER_SEALS,
];

/** The footer site zone; every bazaar page lists this same object (`site: true`). */
export const FOOTER_ZONE: ZoneDefinition = {
    key: "footer",
    label: "composer.zones.footer",
    locked: false,
    site: true,
    accepts: FOOTER_SECTIONS.map((section) => section.type),
    max: FOOTER_SECTIONS.length,
};

export const BAZAAR_SITE: SiteDefinition = {
    label: "composer.pages.site",
    zones: [FOOTER_ZONE],
    settings: [],
    maxSections: FOOTER_SECTIONS.length,
    defaultComposition: () => ({
        zones: {
            footer: [
                instance("d_footer_contact", FOOTER_CONTACT),
                instance("d_footer_promises", FOOTER_PROMISES),
                instance("d_footer_links", FOOTER_LINKS, { columns: structuredClone(DEFAULT_FOOTER_COLUMNS) }),
                instance("d_footer_social", FOOTER_SOCIAL),
                instance("d_footer_about", FOOTER_ABOUT),
                instance("d_footer_seals", FOOTER_SEALS),
            ],
        },
        settings: {},
    }),
};
