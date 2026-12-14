/**
 * The link model: a merchant's link is stored as a small structured value that points at a THING
 * (a category, a product, a page of the shop), never as a URL. The URL is worked out when the page
 * renders, from the target's current localized slug, so renaming a category never breaks a banner
 * and the same link opens the right page in Persian and in English.
 *
 * The set of kinds is open: {@link LinkKindMap} is an interface, so a new kind is one more property
 * here plus one entry in the kind registry (`registry.ts`); TypeScript then insists on the rest.
 */

/** Version of the stored link shape. Bump it (and teach {@link readLink} the old one) on a breaking change. */
export const LINK_VERSION = 1;

/** Locales a link label can carry. `fa` is primary; `en` falls back to it. */
export type LinkLocale = "fa" | "en";

/** An optional per-locale text that replaces the target's own name wherever the link is shown as text. */
export interface LinkLabel {
    fa?: string;
    en?: string;
}

/** Shop pages a link can open. Each template maps a key to its own path (`TEMPLATE_PROFILES`). */
export const PAGE_KEYS = [
    "home",
    "products",
    "categories",
    "brands",
    "search",
    "cart",
    "account",
    "orders",
    "wishlist",
    "login",
    "blog",
] as const;

export type PageKey = (typeof PAGE_KEYS)[number];

/** Catalog narrowing a `search` link may carry (ids, so a rename never breaks it). */
export interface SearchFilters {
    category?: number;
    brand?: number;
    tag?: number;
    on_sale?: boolean;
    in_stock?: boolean;
    sort?: "newest" | "popularity" | "price_asc" | "price_desc" | "discount";
}

/** Sorts a `search` link may pin. */
export const SEARCH_SORTS = ["newest", "popularity", "price_asc", "price_desc", "discount"] as const;

/**
 * Every link kind and its own fields. Augment this interface (and add a registry entry) to add a
 * kind; nothing else in the model changes.
 */
export interface LinkKindMap {
    product: { id: number };
    category: { id: number };
    brand: { id: number };
    tag: { id: number };
    collection: { id: number };
    /** A merchant-made content page (`shop_pages`), by id so a slug rename never breaks the link. */
    shop_page: { id: number };
    /** A blog post (`shop_posts`), by id so a slug rename never breaks the link. */
    post: { id: number };
    /** A blog category (`shop_post_categories`), by id so a slug rename never breaks the link. */
    post_category: { id: number };
    deals: Record<never, never>;
    page: { key: PageKey };
    search: { query: string; filters?: SearchFilters };
    /** An external address (`http(s)` only). */
    url: { href: string };
    /** A shop path no structured kind describes (kept from a raw link: `/about`, `/products?min=…`). */
    path: { href: string };
}

export type LinkKind = keyof LinkKindMap;

/** Fields every link may carry. */
export interface LinkBase {
    /** {@link LINK_VERSION}; absent means 1. */
    v?: number;
    label?: LinkLabel | null;
}

/** One stored link. */
export type LinkValue = { [K in LinkKind]: { kind: K } & LinkKindMap[K] & LinkBase }[LinkKind];

/** The link of one kind. */
export type LinkOf<K extends LinkKind> = Extract<LinkValue, { kind: K }>;

/** Kinds that point at a tenant row by id (validated for tenant ownership on the server). */
export const ENTITY_KINDS = ["product", "category", "brand", "tag", "collection", "shop_page", "post", "post_category"] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export function isEntityKind(kind: string): kind is EntityKind {
    return (ENTITY_KINDS as readonly string[]).includes(kind);
}

/** A tenant reference a link makes (`category` 12). */
export interface LinkRef {
    kind: EntityKind;
    id: number;
}

/** The stable key of a reference (`category:12`): map keys, recents, React keys. */
export function refKey(kind: string, id: number | string): string {
    return `${kind}:${id}`;
}

/** Parses {@link refKey}'s output back (`null` when it is not an entity reference). */
export function parseRefKey(key: string): LinkRef | null {
    const match = /^([a-z_]+):(\d{1,18})$/.exec(key);
    if (!match || !isEntityKind(match[1]!)) return null;
    const id = Number(match[2]);
    return Number.isSafeInteger(id) && id > 0 ? { kind: match[1] as EntityKind, id } : null;
}

/** The tenant reference a link makes, if any. */
export function linkRef(link: LinkValue): LinkRef | null {
    return isEntityKind(link.kind) ? { kind: link.kind, id: (link as { id: number }).id } : null;
}

/**
 * A key identifying the target a link opens (labels ignored): two links with the same key go to
 * the same place. Recents dedupe on it; the picker marks the current pick with it.
 */
export function linkKey(link: LinkValue): string {
    switch (link.kind) {
        case "product":
        case "category":
        case "brand":
        case "tag":
        case "collection":
        case "shop_page":
        case "post":
        case "post_category":
            return refKey(link.kind, link.id);
        case "deals":
            return "deals";
        case "page":
            return `page:${link.key}`;
        case "search": {
            const filters = link.filters
                ? Object.entries(link.filters)
                      .filter(([, value]) => value !== undefined)
                      .sort(([a], [b]) => a.localeCompare(b))
                      .map(([key, value]) => `${key}=${String(value)}`)
                      .join("&")
                : "";
            return `search:${link.query}${filters ? `?${filters}` : ""}`;
        }
        case "url":
        case "path":
            return `${link.kind}:${link.href}`;
    }
}

/** Whether two links open the same target. */
export function sameTarget(a: LinkValue | null | undefined, b: LinkValue | null | undefined): boolean {
    if (!a || !b) return a === b;
    return linkKey(a) === linkKey(b);
}

/** The link's own label in `locale` (English falls back to Persian), or `null`. */
export function labelOf(link: LinkValue, locale: string): string | null {
    const label = link.label;
    if (!label) return null;
    return (locale === "en" ? label.en || label.fa : label.fa || label.en) || null;
}
