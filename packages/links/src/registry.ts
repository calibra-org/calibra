import { normalizeExternal, normalizePath } from "./href";
import {
    type EntityKind,
    type LinkKind,
    type LinkKindMap,
    type LinkOf,
    type LinkValue,
    PAGE_KEYS,
    type PageKey,
    refKey,
    SEARCH_SORTS,
    type SearchFilters,
} from "./model";
import { normalizePageSlug, PAGES_SEGMENT } from "./page-slug";
import { BLOG_CATEGORY_SEGMENT, BLOG_SEGMENT, normalizePostSlug, RESERVED_POST_SLUGS } from "./post-slug";

/**
 * The link kind registry. Every kind declares, as plain data + pure functions:
 *
 * - `group`: the picker filter it is listed under, and `icon` (a lucide icon name each app maps);
 * - `read`: how its fields are validated from untrusted input (the API and the editor run it);
 * - `href`: how it becomes a URL on a given template, from the targets resolved for the request
 *   (`null` hides the link: a deleted or unpublished target never becomes a broken link);
 * - `stableHref`: an id-based URL that needs no lookup (rich text, where nothing resolves later);
 * - `fromPath`: which shop paths it recognizes when a merchant pastes a URL.
 *
 * Searching and tenant checks live on the API's side of the registry (`apps/api/app/services/links`).
 */

/** Picker filters (the chips above the results). */
export const LINK_GROUPS = ["products", "categories", "brands", "tags", "collections", "pages", "posts", "external"] as const;
export type LinkGroup = (typeof LINK_GROUPS)[number];

/** What the API resolved about one referenced row, for building its URL. */
export interface LinkEntity {
    /** The row's slug in the request locale (`id` as a string when it has none). */
    slug: string;
    /** Its name in the request locale. */
    label: string;
    /** `false` for a draft / private / trashed target: the link is hidden. */
    published: boolean;
}

/** Resolved targets keyed by {@link refKey} (`category:12`). */
export type LinkEntities = Record<string, LinkEntity>;

/** A template's own paths for the pages a link can open. */
export interface TemplateLinkProfile {
    pages: Record<PageKey, string>;
    /** The deals page (bazaar has `/deals`; the starter template lists products on sale). */
    deals: string;
}

const COMMON_PAGES: Record<PageKey, string> = {
    home: "/",
    products: "/products",
    categories: "/categories",
    brands: "/products",
    search: "/search",
    cart: "/cart",
    account: "/account",
    orders: "/account/orders",
    wishlist: "/account/lists",
    login: "/login",
    blog: "/blog",
};

/** Path profiles per template key. An unknown template uses `default`'s. */
export const TEMPLATE_PROFILES: Record<string, TemplateLinkProfile> = {
    default: { pages: COMMON_PAGES, deals: "/products?on_sale=1" },
    bazaar: { pages: { ...COMMON_PAGES, brands: "/brands" }, deals: "/deals" },
};

export function profileFor(template: string): TemplateLinkProfile {
    return Object.hasOwn(TEMPLATE_PROFILES, template) ? TEMPLATE_PROFILES[template]! : TEMPLATE_PROFILES.default!;
}

export interface HrefContext {
    template: string;
    entities: LinkEntities;
}

/** A pasted shop path the browser cannot turn into an id on its own (`/category/phones`). */
export interface LookupCandidate {
    lookup: EntityKind;
    slug: string;
}

/** A pasted shop path split up: path segments (locale prefix removed) and query parameters. */
export interface ShopPath {
    segments: string[];
    params: URLSearchParams;
}

export interface LinkKindDefinition<K extends LinkKind> {
    kind: K;
    group: LinkGroup;
    /** A lucide icon name (kebab case); each app maps it to its icon component. */
    icon: string;
    /** Points at a tenant row by id (checked for tenant ownership on every write). */
    entity: boolean;
    /** The kind's own fields from untrusted input, canonical, or `null` when unusable. */
    read(raw: Record<string, unknown>): LinkKindMap[K] | null;
    /** Its URL on a template, or `null` to hide the link. */
    href(link: LinkOf<K>, context: HrefContext): string | null;
    /** An id-based URL that works without a lookup, when the kind has one. */
    stableHref?(link: LinkOf<K>, entity?: LinkEntity): string | null;
    /** Recognizes a pasted shop path. Checked in registry order; the first match wins. */
    fromPath?(path: ShopPath): LinkValue | LookupCandidate | null;
}

function positiveId(raw: unknown): number | null {
    const value = typeof raw === "string" && /^\d{1,15}$/.test(raw) ? Number(raw) : raw;
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function readId(raw: Record<string, unknown>): { id: number } | null {
    const id = positiveId(raw.id);
    return id === null ? null : { id };
}

function encodeSlug(slug: string): string {
    return encodeURIComponent(slug);
}

/** The entity a link points at, when it is live. */
function liveEntity(kind: EntityKind, id: number, context: HrefContext): LinkEntity | null {
    const entity = context.entities[refKey(kind, id)];
    return entity && entity.published ? entity : null;
}

/** A single numeric or slug path segment after `prefix` (`/category/12` → `12`). */
function segmentAfter(path: ShopPath, prefix: string): string | null {
    if (path.segments.length !== 2 || path.segments[0] !== prefix) return null;
    return path.segments[1]!;
}

function idOrLookup<K extends EntityKind>(kind: K, raw: string): LinkValue | LookupCandidate {
    const id = /^\d{1,15}$/.test(raw) ? positiveId(raw) : null;
    return id !== null ? ({ kind, id } as LinkValue) : { lookup: kind, slug: raw };
}

/** A `/products?<param>=…` listing with no other narrowing (sort and page may ride along). */
function onlyListingParam(path: ShopPath, param: string): string | null {
    if (path.segments.length !== 1 || path.segments[0] !== "products") return null;
    const keys = [...new Set(path.params.keys())].filter((key) => key !== "sort" && key !== "page");
    if (keys.length !== 1 || keys[0] !== param) return null;
    const value = path.params.get(param)?.trim();
    return value ? value : null;
}

function entityDefinition<K extends EntityKind>(
    kind: K,
    options: {
        group: LinkGroup;
        icon: string;
        url: (slug: string) => string;
        stable?: (id: number, entity?: LinkEntity) => string | null;
        fromPath: (path: ShopPath) => LinkValue | LookupCandidate | null;
    },
): LinkKindDefinition<K> {
    return {
        kind,
        group: options.group,
        icon: options.icon,
        entity: true,
        read: (raw) => readId(raw) as LinkKindMap[K] | null,
        href: (link, context) => {
            const entity = liveEntity(kind, (link as { id: number }).id, context);
            return entity ? options.url(encodeSlug(entity.slug)) : null;
        },
        stableHref: (link, entity) =>
            options.stable
                ? options.stable((link as { id: number }).id, entity)
                : entity
                  ? options.url(encodeSlug(entity.slug))
                  : null,
        fromPath: options.fromPath,
    };
}

function readFilters(raw: unknown): SearchFilters | undefined | null {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw !== "object" || Array.isArray(raw)) return null;
    const input = raw as Record<string, unknown>;
    const out: SearchFilters = {};
    for (const key of ["category", "brand", "tag"] as const) {
        if (input[key] === undefined || input[key] === null) continue;
        const id = positiveId(input[key]);
        if (id === null) return null;
        out[key] = id;
    }
    for (const key of ["on_sale", "in_stock"] as const) {
        if (input[key] === undefined || input[key] === null || input[key] === false) continue;
        if (input[key] !== true) return null;
        out[key] = true;
    }
    if (input.sort !== undefined && input.sort !== null) {
        if (!(SEARCH_SORTS as readonly unknown[]).includes(input.sort)) return null;
        out.sort = input.sort as SearchFilters["sort"];
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** Search query cap (a search link is a short phrase, not a document). */
export const MAX_SEARCH_QUERY = 100;

function searchHref(link: LinkOf<"search">, context: HrefContext | null): string | null {
    const params = new URLSearchParams();
    if (link.query) params.set("q", link.query);
    const filters = link.filters ?? {};
    for (const key of ["category", "brand", "tag"] as const) {
        const id = filters[key];
        if (id === undefined) continue;
        const entity = context ? context.entities[refKey(key, id)] : undefined;
        if (context && (!entity || !entity.published)) continue;
        params.set(key, entity ? entity.slug : String(id));
    }
    if (filters.on_sale) params.set("on_sale", "1");
    if (filters.in_stock) params.set("in_stock", "1");
    if (filters.sort) params.set("sort", filters.sort);
    const query = params.toString();
    if (!query) return null;
    return `${link.query ? "/search" : "/products"}?${query}`;
}

/** The registry. Order matters only for {@link LinkKindDefinition.fromPath} (first match wins). */
export const LINK_KINDS: { [K in LinkKind]: LinkKindDefinition<K> } = {
    product: entityDefinition("product", {
        group: "products",
        icon: "package",
        url: (slug) => `/product/${slug}`,
        stable: (id) => `/product/${id}`,
        fromPath: (path) => {
            const value = segmentAfter(path, "product");
            return value ? idOrLookup("product", value) : null;
        },
    }),
    category: entityDefinition("category", {
        group: "categories",
        icon: "folder-tree",
        url: (slug) => `/category/${slug}`,
        stable: (id) => `/category/${id}`,
        fromPath: (path) => {
            const value = segmentAfter(path, "category") ?? onlyListingParam(path, "category");
            return value ? idOrLookup("category", value) : null;
        },
    }),
    brand: entityDefinition("brand", {
        group: "brands",
        icon: "badge-check",
        url: (slug) => `/products?brand=${slug}`,
        stable: (id) => `/products?brand=${id}`,
        fromPath: (path) => {
            const value = onlyListingParam(path, "brand");
            return value ? idOrLookup("brand", value) : null;
        },
    }),
    tag: entityDefinition("tag", {
        group: "tags",
        icon: "tag",
        url: (slug) => `/products?tag=${slug}`,
        stable: (id) => `/products?tag=${id}`,
        fromPath: (path) => {
            const value = onlyListingParam(path, "tag");
            return value ? idOrLookup("tag", value) : null;
        },
    }),
    collection: entityDefinition("collection", {
        group: "collections",
        icon: "layout-list",
        url: (slug) => `/collections/${slug}`,
        fromPath: (path) => {
            const value = segmentAfter(path, "collections") ?? onlyListingParam(path, "collection");
            return value ? { lookup: "collection", slug: value } : null;
        },
    }),
    deals: {
        kind: "deals",
        group: "pages",
        icon: "percent",
        entity: false,
        read: () => ({}),
        href: (_link, context) => profileFor(context.template).deals,
        stableHref: () => "/deals",
        fromPath: (path) => {
            if (path.segments.length === 1 && path.segments[0] === "deals" && [...path.params.keys()].length === 0) {
                return { kind: "deals" };
            }
            return onlyListingParam(path, "on_sale") ? { kind: "deals" } : null;
        },
    },
    page: {
        kind: "page",
        group: "pages",
        icon: "file-text",
        entity: false,
        read: (raw) => ((PAGE_KEYS as readonly unknown[]).includes(raw.key) ? { key: raw.key as PageKey } : null),
        href: (link, context) => profileFor(context.template).pages[link.key],
        stableHref: (link) => TEMPLATE_PROFILES.default!.pages[link.key],
        fromPath: (path) => {
            if ([...path.params.keys()].length > 0) return null;
            const joined = `/${path.segments.join("/")}`;
            const bazaar = TEMPLATE_PROFILES.bazaar!.pages;
            const key = PAGE_KEYS.find((candidate) => bazaar[candidate] === joined);
            return key ? { kind: "page", key } : null;
        },
    },
    search: {
        kind: "search",
        group: "pages",
        icon: "search",
        entity: false,
        read: (raw) => {
            const query = typeof raw.query === "string" ? raw.query.replace(/\s+/g, " ").trim() : "";
            if (query.length > MAX_SEARCH_QUERY) return null;
            const filters = readFilters(raw.filters);
            if (filters === null) return null;
            if (!query && !filters) return null;
            return filters ? { query, filters } : { query };
        },
        href: (link, context) => searchHref(link, context),
        stableHref: (link) => searchHref(link, null),
        fromPath: (path) => {
            if (path.segments.length !== 1 || path.segments[0] !== "search") return null;
            const keys = [...new Set(path.params.keys())];
            const query = path.params.get("q")?.trim() ?? "";
            if (!query || keys.some((key) => key !== "q")) return null;
            return { kind: "search", query: query.slice(0, MAX_SEARCH_QUERY) };
        },
    },
    url: {
        kind: "url",
        group: "external",
        icon: "external-link",
        entity: false,
        read: (raw) => {
            const href = typeof raw.href === "string" ? normalizeExternal(raw.href) : null;
            return href ? { href } : null;
        },
        href: (link) => normalizeExternal(link.href),
        stableHref: (link) => normalizeExternal(link.href),
    },
    path: {
        kind: "path",
        group: "pages",
        icon: "link",
        entity: false,
        read: (raw) => {
            const href = typeof raw.href === "string" ? normalizePath(raw.href) : null;
            return href ? { href } : null;
        },
        href: (link) => normalizePath(link.href),
        stableHref: (link) => normalizePath(link.href),
    },
    /**
     * A shop content page. `entityDefinition` encodes the slug once and `parse.ts` decodes path
     * segments once, so neither callback encodes or decodes again.
     */
    shop_page: entityDefinition("shop_page", {
        group: "pages",
        icon: "file-text",
        url: (encodedSlug) => `/${PAGES_SEGMENT}/${encodedSlug}`,
        stable: (id) => `/${PAGES_SEGMENT}/${id}`,
        fromPath: (path) => {
            const value = segmentAfter(path, PAGES_SEGMENT);
            const slug = value ? normalizePageSlug(value) : "";
            return slug ? idOrLookup("shop_page", slug) : null;
        },
    }),
    /**
     * A blog post: `/blog/{slug}`, `stable` `/blog/{id}` (the storefront 301s it). A pasted
     * `/blog/{slug}` is looked up by its normalized slug (old slugs included, server-side); the
     * blog's own segments (`/blog/page`, `/blog/category`, the feed, the preview route) are never a
     * post.
     */
    post: entityDefinition("post", {
        group: "posts",
        icon: "newspaper",
        url: (encodedSlug) => `/${BLOG_SEGMENT}/${encodedSlug}`,
        stable: (id) => `/${BLOG_SEGMENT}/${id}`,
        fromPath: (path) => {
            const value = segmentAfter(path, BLOG_SEGMENT);
            if (value === null || RESERVED_POST_SLUGS.includes(value)) return null;
            if (/^\d{1,15}$/.test(value)) return idOrLookup("post", value);
            const slug = normalizePostSlug(value);
            return slug && !RESERVED_POST_SLUGS.includes(slug) ? idOrLookup("post", slug) : null;
        },
    }),
    /**
     * A blog category's archive: `/blog/category/{slug}`, `stable` `/blog/category/{id}` (the
     * storefront 301s it). A pasted archive path (its first page only) is looked up by its
     * normalized slug, old slugs included, server-side.
     */
    post_category: entityDefinition("post_category", {
        group: "posts",
        icon: "folder",
        url: (encodedSlug) => `/${BLOG_SEGMENT}/${BLOG_CATEGORY_SEGMENT}/${encodedSlug}`,
        stable: (id) => `/${BLOG_SEGMENT}/${BLOG_CATEGORY_SEGMENT}/${id}`,
        fromPath: (path) => {
            const [blog, category, value] = path.segments;
            if (path.segments.length !== 3 || blog !== BLOG_SEGMENT || category !== BLOG_CATEGORY_SEGMENT) return null;
            if (/^\d{1,15}$/.test(value!)) return idOrLookup("post_category", value!);
            const slug = normalizePageSlug(value!);
            return slug ? idOrLookup("post_category", slug) : null;
        },
    }),
};

/** Every registered kind, in registry order. */
export const LINK_KIND_KEYS = Object.keys(LINK_KINDS) as LinkKind[];

export function isLinkKind(kind: unknown): kind is LinkKind {
    return typeof kind === "string" && Object.hasOwn(LINK_KINDS, kind);
}

export function kindDefinition<K extends LinkKind>(kind: K): LinkKindDefinition<K> {
    return LINK_KINDS[kind] as LinkKindDefinition<K>;
}

/** Kinds listed under a picker filter. */
export function kindsOfGroup(group: LinkGroup): LinkKind[] {
    return LINK_KIND_KEYS.filter((kind) => LINK_KINDS[kind].group === group);
}
