import { CATALOG_SORTS, type CatalogParams, type CatalogSort } from "#/lib/catalog-query";

/** How listing cards render (the listing page's `card_style` setting). */
export type CardStyle = "standard" | "dense" | "list";

const CARD_STYLES: readonly CardStyle[] = ["standard", "dense", "list"];

/**
 * The URL value that asks for the shop's own order explicitly. Only needed when the merchant made
 * another sort the default: without a `sort` param the listing then uses that default, so picking
 * "shop order" must say so in the URL. The API ignores the unknown value (shop order).
 */
export const SHOP_ORDER_SORT = "default";

/** The slice of a resolved design this reads (structural, so client modules never import the Composer package). */
export interface ListingDesignSource {
    document: { pages: Record<string, { settings: Record<string, unknown> } | undefined> };
}

/** The listing page settings a page applies: the default sort (`null` = shop order) and the card style. */
export function listingDesign(design: ListingDesignSource): { defaultSort: CatalogSort | null; cardStyle: CardStyle } {
    const settings = design.document.pages.listing?.settings ?? {};
    const sort = settings.default_sort;
    const style = settings.card_style;
    return {
        defaultSort: CATALOG_SORTS.includes(sort as CatalogSort) ? (sort as CatalogSort) : null,
        cardStyle: CARD_STYLES.includes(style as CardStyle) ? (style as CardStyle) : "standard",
    };
}

/** The params a listing loads with: the URL's, with the merchant's default sort when the URL has none. */
export function withDefaultSort(params: CatalogParams, defaultSort: CatalogSort | null): CatalogParams {
    return params.sort === undefined && defaultSort ? { ...params, sort: defaultSort } : params;
}

/** The sort in effect: the URL's (an explicit `sort=default` is the shop order), else the merchant's default. */
export function effectiveSort(params: CatalogParams, defaultSort: CatalogSort | null): CatalogSort | null {
    if (params.sort === undefined) return defaultSort;
    return CATALOG_SORTS.includes(params.sort as CatalogSort) ? (params.sort as CatalogSort) : null;
}

/**
 * The URL change for picking a sort: the merchant's default (or the shop order with no default)
 * clears the param so shared links stay short; the shop order over another default is explicit.
 */
export function sortChange(next: CatalogSort | null, defaultSort: CatalogSort | null): string | null {
    if (next === defaultSort) return null;
    return next ?? SHOP_ORDER_SORT;
}

/** The label key of a sort option (`null` is the shop's own order). */
export function sortKey(sort: string | null): string {
    return sort ?? "default";
}
