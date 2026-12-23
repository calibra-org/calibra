import "server-only";
import { resolveDesign } from "#/composer/runtime/resolve-design";
import { type CatalogSort, PAGE_SIZE } from "#/lib/catalog-query";
import { getAttributesWithTerms, getBrands, getMoneyConfig, type ProductListQuery } from "#/lib/data";
import type { MoneyFormatConfig } from "#/lib/format";

import type { FacetAttribute, FacetBrand } from "../lib/filter-model";

import type { CardRows } from "./card-rows";
import { type CardStyle, listingDesign } from "./design-settings";
import { type ListingShape, listingShape } from "./listing-shape";

/** How many attribute facets a listing offers (`loadListing`'s own cap). */
const MAX_ATTRIBUTE_FACETS = 6;

/** What every listing skeleton knows about the shop: its filters, currency and listing settings. */
export interface ListingChrome {
    brands: FacetBrand[];
    attributes: FacetAttribute[];
    currency: string;
    cardStyle: CardStyle;
    defaultSort: CatalogSort | null;
}

/** A price span in display major units, rounded outwards like the price filter's own. */
export function majorSpan(span: ListingShape["price"], money: MoneyFormatConfig): { min: number; max: number } | null {
    if (!span || !(span.max > span.min)) return null;
    const ratio = money.baseRatio > 0 ? money.baseRatio : 1;
    return { min: Math.floor(span.min / ratio), max: Math.ceil(span.max / ratio) };
}

/** The shop-wide parts of a listing, from the same cached reads the page itself starts with. */
export async function loadListingChrome(): Promise<ListingChrome> {
    const [brands, attributes, money, design] = await Promise.all([
        getBrands(),
        getAttributesWithTerms(),
        getMoneyConfig(),
        resolveDesign("bazaar"),
    ]);
    return {
        brands: brands
            .filter((brand) => (brand.name ?? "").trim() !== "")
            .map((brand) => ({ value: brand.slug ?? String(brand.id), label: brand.name!.trim() })),
        attributes: attributes
            .filter(({ terms }) => terms.some((term) => term.slug))
            .slice(0, MAX_ATTRIBUTE_FACETS)
            .map(({ attribute, terms }) => ({
                code: attribute.code,
                name: attribute.name ?? attribute.code,
                terms: terms
                    .filter((term) => term.slug)
                    .map((term) => ({ slug: term.slug!, label: term.name ?? "", color: null })),
            })),
        currency: money.symbol,
        ...listingDesign(design),
    };
}

/** The count, price span and card rows of a listing's first page, as skeleton props. */
export async function loadListingFacts(
    query: ProductListQuery,
): Promise<{ total?: number; price?: { min: number; max: number } | null; cards?: CardRows[] }> {
    const [shape, money] = await Promise.all([listingShape({ page: 1, limit: PAGE_SIZE, ...query }), getMoneyConfig()]);
    return shape ? { total: shape.total, price: majorSpan(shape.price, money), cards: shape.cards } : {};
}
