import "server-only";
import { cache } from "react";

import { type CatalogParams, toProductQuery } from "#/lib/catalog-query";
import { pickCategoryImage } from "#/lib/category-image";
import { type CardProduct, toCardProduct } from "#/lib/client/card-product";
import type { ProductPage } from "#/lib/client/use-infinite-products";
import {
    getAttributesWithTerms,
    getBrands,
    getMoneyConfig,
    getPopularSearchTerms,
    getProductFacets,
    listProducts,
    type ProductListQuery,
} from "#/lib/data";
import type { MoneyFormatConfig } from "#/lib/format";

/** A brand facet option (URL value + label). */
export interface CatalogBrandOption {
    value: string;
    label: string;
}

/** An attribute facet with its terms (`color` is the term's `color_hex`, or `null`). */
export interface CatalogAttributeOption {
    code: string;
    name: string;
    terms: { slug: string; label: string; color: string | null }[];
}

/** Everything a listing page renders from (template-agnostic; the bazaar listing is its first user). */
export interface ListingModel {
    /** The first page as cards (the infinite list continues it through `/api/products`). */
    page: ProductPage;
    brands: CatalogBrandOption[];
    attributes: CatalogAttributeOption[];
    /** The listing's price span (current filters except price) in display major units, or `null`. */
    price: { min: number; max: number } | null;
    money: MoneyFormatConfig;
    /** Best sellers to suggest when the listing is empty (never a dead end); `[]` otherwise. */
    fallback: CardProduct[];
    /** The shop's most searched terms, for an empty search (W14); `[]` otherwise. */
    searchTerms: string[];
}

/** How many attribute facets a listing offers (the API filters one attribute at a time). */
const MAX_ATTRIBUTE_FACETS = 6;

/** A minor amount (base currency) → display major units, matching the price filter's own conversion. */
function toMajor(minor: number | null | undefined, money: MoneyFormatConfig): number | null {
    if (minor === null || minor === undefined || !Number.isFinite(minor)) return null;
    const ratio = money.baseRatio > 0 ? money.baseRatio : 1;
    return minor / ratio;
}

/** The price of the cheapest / dearest product the query matches (the API's facets, one cached call). */
export async function priceSpan(query: ProductListQuery, money: MoneyFormatConfig): Promise<{ min: number; max: number } | null> {
    const facets = await getProductFacets(query).catch(() => null);
    const min = toMajor(facets?.price?.min, money);
    const max = toMajor(facets?.price?.max, money);
    if (min === null || max === null || !(max > min)) return null;
    return { min: Math.floor(min), max: Math.ceil(max) };
}

/**
 * Load a catalog listing: the first page for the URL's params (with the page's fixed params on top,
 * e.g. a category page's category), the brand and attribute facets, and the price span the price
 * filter slides over. One parallel round; the facets are request-cached loaders. A failed listing
 * call throws (the route's `error.tsx` offers a retry) rather than pretending nothing matches.
 */
export async function loadListing(params: CatalogParams, fixed: Partial<CatalogParams> = {}): Promise<ListingModel> {
    const money = await getMoneyConfig();
    const query = toProductQuery({ ...params, ...fixed }, money);
    const [result, brands, attributes, price] = await Promise.all([
        listProducts(query),
        getBrands(),
        getAttributesWithTerms(),
        priceSpan(query, money),
    ]);
    const empty = result.meta.total === 0;
    const [fallback, searchTerms] = await Promise.all([
        empty ? cardRail({ sort: "popularity", limit: 12 }) : Promise.resolve([]),
        empty && params.q ? getPopularSearchTerms() : Promise.resolve([]),
    ]);
    return {
        page: { data: result.data.map(toCardProduct), meta: result.meta },
        brands: brands
            .filter((b) => (b.name ?? "").trim() !== "")
            .map((b) => ({ value: b.slug ?? String(b.id), label: b.name!.trim() })),
        attributes: attributes
            .filter(({ terms }) => terms.some((term) => term.slug))
            .slice(0, MAX_ATTRIBUTE_FACETS)
            .map(({ attribute, terms }) => ({
                code: attribute.code,
                name: attribute.name ?? attribute.code,
                terms: terms
                    .filter((term) => term.slug)
                    .map((term) => ({
                        slug: term.slug!,
                        label: term.name ?? term.slug!,
                        color: typeof term.color_hex === "string" && term.color_hex !== "" ? term.color_hex : null,
                    })),
            })),
        price,
        money,
        fallback,
        searchTerms: searchTerms.filter((term) => term !== (params.q ?? "").trim().toLowerCase()),
    };
}

/** A small product list as cards (rails on landing pages); failures render as an empty rail. */
export async function cardRail(query: ProductListQuery): Promise<CardProduct[]> {
    try {
        return (await listProducts(query)).data.map(toCardProduct);
    } catch {
        return [];
    }
}

/** What a category landing page renders beyond the category itself. */
export interface CategoryLandingModel {
    /** Products in the category (direct links, as the API filters). */
    total: number;
    deals: CardProduct[];
    popular: CardProduct[];
    /** What `popular`'s rank rests on (D11, W15): only `sales` may be titled "best sellers". */
    popularRankedBy: "sales" | "engagement";
    newest: CardProduct[];
    featured: CardProduct[];
    /** The category's price span in display major units (price shortcut tiles), or `null`. */
    price: { min: number; max: number } | null;
    /** The display currency label (price shortcut tiles). */
    currency: string;
    /** A product photo per sub-category id (for tiles when the API sends no category image), or `null`. */
    tileImages: Record<number, string | null>;
}

/** A category a photo is wanted for. */
export interface ImageCategory {
    id: number;
    name: string;
}

/** How many best sellers per category the photo is chosen from. */
const IMAGE_CANDIDATES = 4;

/** Request-memoized: the hub and a landing can ask for the same set without a second round. */
const loadCategoryImages = cache(async (serialized: string): Promise<Record<number, string | null>> => {
    const categories = JSON.parse(serialized) as ImageCategory[];
    const lists = await Promise.all(
        categories.map((category) => cardRail({ category: String(category.id), sort: "popularity", limit: IMAGE_CANDIDATES })),
    );
    const used = new Set<string>();
    return Object.fromEntries(
        categories.map((category, i) => [category.id, pickCategoryImage(category.name, lists[i] ?? [], used)]),
    );
});

/**
 * A product photo per category, for tiles while the API serves no category images (G2): chosen
 * from each category's best sellers by `pickCategoryImage()` — a product named like the category
 * first, and no photo twice on the page while another is available. One small read per category,
 * in parallel and memoized per request; failures are `null`. Drop it once categories carry images.
 */
export function categoryImages(categories: readonly ImageCategory[]): Promise<Record<number, string | null>> {
    if (categories.length === 0) return Promise.resolve({});
    return loadCategoryImages(JSON.stringify(categories.map(({ id, name }) => ({ id, name }))));
}

/**
 * Load a category landing's rails in one parallel round: live deals, best sellers, newest and
 * featured products of the category, its product count and price span, plus one product photo per
 * `tileCategories` entry for the sub-category tiles. Rails that fail or come back
 * empty are simply empty (the view hides them).
 */
export async function loadCategoryLanding(
    categoryId: number,
    tileCategories: readonly ImageCategory[] = [],
): Promise<CategoryLandingModel> {
    const category = String(categoryId);
    const money = await getMoneyConfig();
    const [deals, popular, newest, featured, price, tileImages] = await Promise.all([
        cardRail({ category, on_sale: true, limit: 16 }),
        listProducts({ category, sort: "popularity", limit: 12 }).catch(() => null),
        cardRail({ category, sort: "newest", limit: 12 }),
        cardRail({ category, featured: true, limit: 12 }),
        priceSpan({ category }, money),
        categoryImages(tileCategories),
    ]);
    return {
        total: popular?.meta.total ?? 0,
        deals: deals.filter((product) => product.on_sale),
        popular: (popular?.data ?? []).map(toCardProduct),
        popularRankedBy: popular?.meta.ranked_by === "sales" ? "sales" : "engagement",
        newest,
        featured,
        price,
        currency: money.symbol,
        tileImages,
    };
}
