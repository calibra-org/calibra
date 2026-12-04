import { type CatalogParams, catalogHref } from "#/lib/catalog-query";

/**
 * A W19 brand chip's link (`docs/recommendations-reference.md`): this listing with the brand filter applied
 * (the listing's own filter, nothing new), keeping its sort and dropping the page. Pure.
 */
export function shortcutHref(pathname: string, params: CatalogParams, brand: string): string {
    return catalogHref(pathname, params, { brand });
}
