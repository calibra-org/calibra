import "server-only";
import type { StorefrontOperations, StorefrontSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { cacheLife, cacheTag } from "next/cache";

import { type BatchLoader, createBatchLoader } from "#/lib/batch-loader";

import { publicApi, type TenantKey } from "./client";
import { canonicalKey, isCacheableList } from "./keys";
import { hasTaxonomyValues, isKnownListQuery } from "./known";
import { boundaryLife } from "./life";
import { collectionBySlug } from "./shop";
import { tagsFor, tenantTag } from "./tags";
import { attributesWithTerms, brands, categories } from "./taxonomy";

type Schemas = StorefrontSchemas["schemas"];
export type Product = Schemas["Product"];
export type PaginationMeta = Schemas["PaginationMeta"];
export type ProductFacets = Schemas["ProductFacets"];

export type ProductListQuery = NonNullable<StorefrontOperations["catalogProductsIndex"]["parameters"]["query"]> & {
    attribute?: string;
    attribute_term?: string;
    featured?: boolean;
};

/** One page of a product list: the cards and the pagination meta. */
export type ProductListPage = {
    data: Product[];
    /** `ranked_by` comes with `sort=popularity`: what the shop's best-seller rank is based on (D11). */
    meta: PaginationMeta & { ranked_by?: "sales" | "engagement" };
};

/** The API's cap on lists per `GET /products/batch`. */
const PRODUCT_LIST_BATCH_MAX = 16;

/** The `GET /products` query string of a canonical list key (the batch endpoint's `q`). */
function listQueryString(key: string): string {
    /** Every listing renders cards: the slim projection skips sku, dimensions, descriptions and the gallery. */
    const params = new URLSearchParams({ fields: "card" });
    for (const [name, value] of Object.entries(JSON.parse(key) as Record<string, unknown>)) {
        if (value === undefined || value === null) continue;
        params.set(name, String(value));
    }
    return params.toString();
}

function emptyPage(key: string): ProductListPage {
    return { data: [], meta: { page: 1, limit: (JSON.parse(key) as ProductListQuery).limit ?? 20, total: 0, lastPage: 0 } };
}

/** The lists of one window in one API round trip: one list → `GET /products`, more → `GET /products/batch`. */
async function fetchProductLists(tenant: TenantKey, locale: Locale, keys: string[]): Promise<ProductListPage[]> {
    const api = publicApi(tenant, locale);
    if (keys.length === 1) {
        const query = JSON.parse(keys[0]!) as ProductListQuery;
        const { data } = await api.storefront.GET("/api/v1/products", { params: { query: { fields: "card", ...query } } });
        return [data ?? emptyPage(keys[0]!)];
    }
    const { data } = await api.storefront.GET("/api/v1/products/batch", { params: { query: { q: keys.map(listQueryString) } } });
    if (!data) throw new Error("product list batch failed");
    return data.data;
}

/**
 * Cache MISSES that start in the same moment share one API call, across every request in this
 * process, per shop and locale. The batcher is cookie-free (it only ever calls {@link publicApi}
 * with the group's own tenant), so grouping misses of different requests leaks nothing; each window
 * gets a fresh batcher, so nothing is memoized beyond the window (the cache does that).
 */
const windows = new Map<string, BatchLoader<string, ProductListPage>>();

function missBatcher(tenant: TenantKey, locale: Locale): BatchLoader<string, ProductListPage> {
    const group = `${tenant.slug}\u0000${locale}`;
    let loader = windows.get(group);
    if (!loader) {
        loader = createBatchLoader<string, ProductListPage>((keys) => fetchProductLists(tenant, locale, keys), {
            maxBatchSize: PRODUCT_LIST_BATCH_MAX,
            schedule: (flush) =>
                void setTimeout(() => {
                    windows.delete(group);
                    flush();
                }, 0),
        });
        windows.set(group, loader);
    }
    return loader;
}

/**
 * One cached page of the catalog for a canonical query key ({@link canonicalKey}). Tagged with the
 * shop's catalog (any product, deal, collection or taxonomy write busts it) and capped to the next
 * sale or deal boundary among its rows. Errors throw and are never cached.
 */
export async function productListPage(tenant: TenantKey, locale: Locale, key: string): Promise<ProductListPage> {
    "use cache: remote";
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "catalog")));
    const page = await missBatcher(tenant, locale).load(key);
    const capped = boundaryLife(page.data, Date.now());
    if (capped) cacheLife(capped);
    else cacheLife("catalog");
    return page;
}

/**
 * A list that must not be cached (free-text search, price ranges, deep pages): the same cookie-free
 * client, straight to the API.
 */
export async function productListLive(tenant: TenantKey, locale: Locale, query: ProductListQuery): Promise<ProductListPage> {
    const key = canonicalKey(query);
    const [page] = await fetchProductLists(tenant, locale, [key]);
    return page!;
}

/**
 * A listing's facets (match count + price span) for a canonical query key without price bounds,
 * paging or sort.
 */
export async function productFacets(tenant: TenantKey, locale: Locale, key: string): Promise<ProductFacets | null> {
    "use cache: remote";
    cacheLife("catalog");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "catalog")));
    const query = JSON.parse(key) as ProductListQuery;
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/products/facets", { params: { query } });
    return data?.data ?? null;
}

/**
 * The shop's most searched terms (`GET /storefront/search-terms`, W14): the no-results page's
 * suggestion chips. A shop-wide aggregate (5+ searches in 30 days, latest day found results), cached
 * with the catalog; the API caches it an hour too.
 */
export async function popularSearchTerms(tenant: TenantKey, locale: Locale, limit: number): Promise<string[]> {
    "use cache: remote";
    cacheLife("catalog");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "catalog")));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/search-terms", {
        params: { query: { limit } },
    });
    return (data?.data ?? []).map((row) => row.term);
}

/** A listing's facets read live (a key the shared cache must not hold, see {@link sharedListAllowed}). */
export async function productFacetsLive(tenant: TenantKey, locale: Locale, key: string): Promise<ProductFacets | null> {
    const query = JSON.parse(key) as ProductListQuery;
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/products/facets", { params: { query } });
    return data?.data ?? null;
}

/**
 * Whether a list (or facets) query may be served from, and stored in, the shared cache: it must be
 * cacheable by shape ({@link isCacheableList}: no search, price range, deep page or oversized limit)
 * AND every taxonomy value in it must name something this shop has (its cached categories, brands,
 * attribute terms and collections; `known.ts`). A visitor who types random filter values gets a live
 * read instead of a new shared entry (security review finding 1).
 */
export async function sharedListAllowed(tenant: TenantKey, locale: Locale, query: ProductListQuery): Promise<boolean> {
    if (!isCacheableList(query)) return false;
    if (query.collection !== undefined && query.collection !== null && query.collection !== "") {
        if ((await collectionBySlug(tenant, locale, String(query.collection))) === null) return false;
    }
    if (!hasTaxonomyValues(query)) return true;
    const [categoryRows, brandRows, attributeRows] = await Promise.all([
        categories(tenant, locale),
        brands(tenant, locale),
        attributesWithTerms(tenant, locale),
    ]);
    return isKnownListQuery(query, { categories: categoryRows, brands: brandRows, attributes: attributeRows });
}
