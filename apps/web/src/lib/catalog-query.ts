import { majorInputToMinor, type MoneyFormatConfig } from "#/lib/format";

/** The catalog's URL state (`/products?brand=…&min=…&sort=…`). Values are raw strings from the URL. */
export interface CatalogParams {
    q?: string;
    category?: string;
    brand?: string;
    /** A product tag (slug or id): merchant links such as banners open a tag's products. */
    tag?: string;
    min?: string;
    max?: string;
    in_stock?: string;
    on_sale?: string;
    featured?: string;
    /** `attributeCode:termSlug`, e.g. `color:color-red`. */
    attr?: string;
    /** `live`: only products a curated deal prices now (the `/deals` page pins it when deals are curated). */
    deal?: string;
    /** A public collection's slug (the `/collections/<slug>` page pins it). */
    collection?: string;
    sort?: string;
    page?: string;
}

/** The sorts the default template offers in its sort control. */
export const SORTS = ["featured", "newest", "price_asc", "price_desc", "popularity"] as const;
/** Every sort a catalog URL may carry: the offered ones plus biggest discount and deal ending soonest. */
export const CATALOG_SORTS = [...SORTS, "discount", "deal_ending"] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];

export const PAGE_SIZE = 24;

function first(value: string | string[] | undefined): string | undefined {
    const v = Array.isArray(value) ? value[0] : value;
    return v === undefined || v.trim() === "" ? undefined : v.trim();
}

/** Read the catalog params out of Next's `searchParams`, ignoring arrays and blanks. */
export function readCatalogParams(raw: Record<string, string | string[] | undefined>): CatalogParams {
    const keys: (keyof CatalogParams)[] = [
        "q",
        "category",
        "brand",
        "tag",
        "min",
        "max",
        "in_stock",
        "on_sale",
        "featured",
        "attr",
        "deal",
        "collection",
        "sort",
        "page",
    ];
    const out: CatalogParams = {};
    for (const key of keys) {
        const value = first(raw[key]);
        if (value !== undefined) out[key] = value;
    }
    return out;
}

/**
 * Translate URL state into the `GET /products` query the API documents. Prices typed in the display
 * currency are converted to BASE minor units with the shop's own ratio; unknown sorts are dropped.
 */
export function toProductQuery(params: CatalogParams, money: MoneyFormatConfig) {
    const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
    const [attribute, attributeTerm] = params.attr?.includes(":") ? params.attr.split(":", 2) : [undefined, undefined];
    const sort = CATALOG_SORTS.includes(params.sort as CatalogSort) ? (params.sort as CatalogSort) : undefined;
    const min = majorInputToMinor(params.min, money);
    const max = majorInputToMinor(params.max, money);
    return {
        page,
        limit: PAGE_SIZE,
        ...(params.q ? { search: params.q.slice(0, 100) } : {}),
        ...(params.category ? { category: params.category } : {}),
        ...(params.brand ? { brand: params.brand } : {}),
        ...(params.tag ? { tag: params.tag.slice(0, 120) } : {}),
        ...(min !== null ? { min_price: min } : {}),
        ...(max !== null ? { max_price: max } : {}),
        ...(params.in_stock ? { stock_status: "in_stock" as const } : {}),
        ...(params.on_sale ? { on_sale: true } : {}),
        ...(params.featured ? { featured: true } : {}),
        ...(attribute && attributeTerm ? { attribute, attribute_term: attributeTerm } : {}),
        ...(params.deal === "live" ? { deal: "live" as const } : {}),
        ...(params.collection ? { collection: params.collection.slice(0, 120) } : {}),
        ...(sort ? { sort } : {}),
    };
}

/** The params after some changes (`null` removes one); page resets unless set. */
export function changedParams(
    params: CatalogParams,
    changes: Partial<Record<keyof CatalogParams, string | null>>,
): CatalogParams {
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) if (value !== undefined) next[key] = value;
    if (!("page" in changes)) delete next.page;
    for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === undefined || value === "") delete next[key];
        else next[key] = value;
    }
    return next;
}

/** Build a catalog URL with some params changed (`null` removes one); page resets unless set. */
export function catalogHref(
    pathname: string,
    params: CatalogParams,
    changes: Partial<Record<keyof CatalogParams, string | null>>,
): string {
    const qs = new URLSearchParams(changedParams(params, changes) as Record<string, string>).toString();
    return qs ? `${pathname}?${qs}` : pathname;
}

/** The narrowing filters a shopper can add or remove (sort, page, query, and a page's fixed category excluded). */
export const FILTER_KEYS = ["in_stock", "on_sale", "featured", "brand", "min", "max", "attr"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

/** Whether any narrowing filter (beyond sort/page/fixed category) is active. */
export function hasActiveFilters(params: CatalogParams): boolean {
    return FILTER_KEYS.some((key) => Boolean(params[key]));
}

/** A change set that removes every narrowing filter (keeps the query and sort). */
export function clearedFilters(): Partial<Record<keyof CatalogParams, null>> {
    return Object.fromEntries(FILTER_KEYS.map((key) => [key, null]));
}
