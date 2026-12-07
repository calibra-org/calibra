import { createMeiliEngine } from "./meili_engine.js";

/**
 * The storefront search engine contract. The only implementation is Meilisearch
 * (`meili_engine.ts`); specs install an in-memory fake (`tests/helpers/search.ts`).
 *
 * **Tenant isolation is structural**: every method takes the tenant id first and the engine derives
 * the index names from it (`t{id}_products`, `t{id}_taxonomy`). Callers pass `currentTenantId()`
 * (the request's resolved tenant) or the job payload's tenant, never anything a shopper sent, so
 * one shop's query can only ever reach its own indexes.
 */

/** One product as the search sees it: every field is folded text or a ranking signal. */
export interface ProductSearchDocument {
    id: number;
    name_fa: string;
    name_en: string;
    slug_fa: string;
    slug_en: string;
    sku: string;
    gtin: string;
    brands: string[];
    categories: string[];
    tags: string[];
    /** Other-script spellings of the words in its names and slugs (`aliasSpellings`: "iphone" → «آیفون»). */
    name_aliases: string[];
    /** Other-script spellings of the words in its brand, category and tag names. */
    term_aliases: string[];
    /** 1 when purchasable (in stock, on backorder, or unmanaged): ranked before sold-out products. */
    in_stock: number;
    review_count: number;
    featured: number;
    /** The full reindex that last wrote the document; older ones are pruned when a reindex ends. */
    generation: number;
}

/** A category or a brand, for suggestions (`id` is `c{id}` / `b{id}`). */
export interface TaxonomySearchDocument {
    id: string;
    kind: "category" | "brand";
    ref_id: number;
    name_fa: string;
    name_en: string;
    slug_fa: string;
    slug_en: string;
    /** Other-script spellings of the words in its names and slugs. */
    aliases: string[];
    /** Published products linked to it: busier categories and brands are suggested first. */
    product_count: number;
    generation: number;
}

/** Ids a suggestion query matched, best first. */
export interface SuggestHits {
    products: number[];
    categories: number[];
    brands: number[];
}

export interface SearchEngine {
    /** Create the tenant's indexes if missing and (re)apply their settings; waits until applied. */
    ensureIndexes(tenantId: bigint): Promise<void>;
    upsertProducts(tenantId: bigint, documents: ProductSearchDocument[], wait?: boolean): Promise<void>;
    deleteProducts(tenantId: bigint, ids: number[], wait?: boolean): Promise<void>;
    upsertTaxonomy(tenantId: bigint, documents: TaxonomySearchDocument[], wait?: boolean): Promise<void>;
    /** Delete every document of both indexes written by a generation older than `generation`. */
    pruneOlderThan(tenantId: bigint, generation: number, scope: "products" | "taxonomy" | "all"): Promise<void>;
    /** Product ids matching `query` (already folded), most relevant first, at most `limit`. */
    searchProductIds(tenantId: bigint, query: string, limit: number): Promise<number[]>;
    /** Products, categories and brands matching `query` (already folded), in one round trip. */
    suggest(
        tenantId: bigint,
        query: string,
        limits: { products: number; categories: number; brands: number },
    ): Promise<SuggestHits>;
    /** Drop both indexes of a tenant (tenant removal, a full rebuild from scratch). */
    dropTenant(tenantId: bigint): Promise<void>;
}

let installed: SearchEngine | null | undefined;

/** The active engine, or `null` when Meilisearch is not configured (Postgres serves every query). */
export function searchEngine(): SearchEngine | null {
    if (installed !== undefined) return installed;
    installed = createMeiliEngine();
    return installed;
}

/** Test seam: install `engine` (a fake, or `null` for "not configured"), or `undefined` to go back to the configured one. */
export function setSearchEngine(engine: SearchEngine | null | undefined): void {
    installed = engine;
}
