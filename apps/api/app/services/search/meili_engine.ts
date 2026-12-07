import type { Meilisearch } from "meilisearch";

import { getMeilisearch } from "#services/meilisearch";
import env from "#start/env";

import type { ProductSearchDocument, SearchEngine, SuggestHits, TaxonomySearchDocument } from "./engine.js";
import { SearchIndexMissingError } from "./errors.js";
import { MeiliReadError, meiliPost } from "./meili_read.js";

/**
 * Meilisearch implementation of {@link SearchEngine}.
 *
 * **One index pair per tenant** (`<prefix>t{id}_products`, `<prefix>t{id}_taxonomy`) rather than one
 * shared index with a `tenant_id` filter and tenant tokens:
 *  - isolation holds by construction: a query is addressed to one tenant's index, so a forgotten or
 *    wrong filter cannot return another shop's products (with a shared index, isolation would rest
 *    on every call site remembering `filter: tenant_id = …`);
 *  - tenant tokens only matter when browsers query Meilisearch directly; here the API is the only
 *    client (the storefront goes through its BFF), so the master key never leaves the server;
 *  - relevance statistics (word frequencies) stay per shop, a shop's reindex or removal is one
 *    index operation, and a big shop never slows a small one's queries.
 * The cost is one index pair per shop; Meilisearch opens indexes lazily and keeps a bounded set
 * mapped, so idle shops cost disk, not memory.
 */

/**
 * Ranking: relevance first, then purchasable before sold out, then the most-reviewed. The alias
 * fields (other-script spellings, `#services/search/aliases`) sit right below the text they were
 * derived from, so the `attribute` rule prefers the spelling the merchant actually wrote.
 */
const PRODUCT_SETTINGS = {
    searchableAttributes: [
        "name_fa",
        "name_en",
        "name_aliases",
        "brands",
        "categories",
        "tags",
        "term_aliases",
        "sku",
        "gtin",
        "slug_fa",
        "slug_en",
    ],
    displayedAttributes: ["id"],
    filterableAttributes: ["generation"],
    rankingRules: [
        "words",
        "typo",
        "proximity",
        "attribute",
        "sort",
        "exactness",
        "in_stock:desc",
        "review_count:desc",
        "featured:desc",
    ],
    /** Persian product words are short; the defaults (5 / 9) would allow no typo in most of them. */
    typoTolerance: { enabled: true, minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 }, disableOnAttributes: ["sku", "gtin"] },
    pagination: { maxTotalHits: 1000 },
};

const TAXONOMY_SETTINGS = {
    searchableAttributes: ["name_fa", "name_en", "aliases", "slug_fa", "slug_en"],
    displayedAttributes: ["ref_id", "kind"],
    filterableAttributes: ["kind", "generation"],
    rankingRules: ["words", "typo", "proximity", "attribute", "sort", "exactness", "product_count:desc"],
    typoTolerance: { enabled: true, minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 } },
};

/** A shopper is waiting on a search: past this, Postgres answers instead. */
const SEARCH_TIMEOUT_MS = 800;
/** Index writes from jobs and the reindex command. */
const TASK_TIMEOUT_MS = 120_000;

function prefix(): string {
    return (env.get("MEILISEARCH_INDEX_PREFIX") ?? "").trim();
}

export function productIndexName(tenantId: bigint): string {
    return `${prefix()}t${tenantId}_products`;
}

export function taxonomyIndexName(tenantId: bigint): string {
    return `${prefix()}t${tenantId}_taxonomy`;
}

function isIndexMissing(error: unknown): boolean {
    const cause = error as { cause?: { code?: string }; code?: string };
    return cause?.cause?.code === "index_not_found" || cause?.code === "index_not_found";
}

/** Positive integer ids of `field` in `hits`. */
function ids(hits: Array<Record<string, unknown>> | undefined, field: string): number[] {
    return (hits ?? []).map((hit) => Number(hit[field])).filter((id) => Number.isInteger(id) && id > 0);
}

class MeiliSearchEngine implements SearchEngine {
    constructor(
        private readonly client: Meilisearch,
        private readonly host: string,
        private readonly apiKey: string,
    ) {}

    async ensureIndexes(tenantId: bigint): Promise<void> {
        for (const [uid, settings] of [
            [productIndexName(tenantId), PRODUCT_SETTINGS],
            [taxonomyIndexName(tenantId), TAXONOMY_SETTINGS],
        ] as const) {
            try {
                await this.client.getRawIndex(uid);
            } catch (error) {
                if (!isIndexMissing(error)) throw error;
                await this.client.createIndex(uid, { primaryKey: "id" }).waitTask({ timeout: TASK_TIMEOUT_MS });
            }
            await this.client.index(uid).updateSettings(settings).waitTask({ timeout: TASK_TIMEOUT_MS });
        }
    }

    async upsertProducts(tenantId: bigint, documents: ProductSearchDocument[], wait = false): Promise<void> {
        if (documents.length === 0) return;
        const task = this.client.index(productIndexName(tenantId)).addDocuments(documents, { primaryKey: "id" });
        if (wait) await task.waitTask({ timeout: TASK_TIMEOUT_MS });
        else await task;
    }

    async deleteProducts(tenantId: bigint, ids: number[], wait = false): Promise<void> {
        if (ids.length === 0) return;
        const task = this.client.index(productIndexName(tenantId)).deleteDocuments(ids);
        if (wait) await task.waitTask({ timeout: TASK_TIMEOUT_MS });
        else await task;
    }

    async upsertTaxonomy(tenantId: bigint, documents: TaxonomySearchDocument[], wait = false): Promise<void> {
        if (documents.length === 0) return;
        const task = this.client.index(taxonomyIndexName(tenantId)).addDocuments(documents, { primaryKey: "id" });
        if (wait) await task.waitTask({ timeout: TASK_TIMEOUT_MS });
        else await task;
    }

    async pruneOlderThan(tenantId: bigint, generation: number, scope: "products" | "taxonomy" | "all"): Promise<void> {
        const uids =
            scope === "all"
                ? [productIndexName(tenantId), taxonomyIndexName(tenantId)]
                : [scope === "products" ? productIndexName(tenantId) : taxonomyIndexName(tenantId)];
        for (const uid of uids) {
            await this.client
                .index(uid)
                .deleteDocuments({ filter: `generation < ${Math.trunc(generation)}` })
                .waitTask({ timeout: TASK_TIMEOUT_MS });
        }
    }

    async searchProductIds(tenantId: bigint, query: string, limit: number): Promise<number[]> {
        const result = await this.read<{ hits: Array<Record<string, unknown>> }>(
            tenantId,
            `/indexes/${encodeURIComponent(productIndexName(tenantId))}/search`,
            { q: query, limit, attributesToRetrieve: ["id"] },
        );
        return ids(result.hits, "id");
    }

    async suggest(
        tenantId: bigint,
        query: string,
        limits: { products: number; categories: number; brands: number },
    ): Promise<SuggestHits> {
        const taxonomy = taxonomyIndexName(tenantId);
        const response = await this.read<{ results: Array<{ hits: Array<Record<string, unknown>> }> }>(
            tenantId,
            "/multi-search",
            {
                queries: [
                    { indexUid: productIndexName(tenantId), q: query, limit: limits.products, attributesToRetrieve: ["id"] },
                    {
                        indexUid: taxonomy,
                        q: query,
                        limit: limits.categories,
                        filter: "kind = category",
                        attributesToRetrieve: ["ref_id"],
                    },
                    {
                        indexUid: taxonomy,
                        q: query,
                        limit: limits.brands,
                        filter: "kind = brand",
                        attributesToRetrieve: ["ref_id"],
                    },
                ],
            },
        );
        const [products, categories, brands] = response.results;
        return {
            products: ids(products?.hits, "id"),
            categories: ids(categories?.hits, "ref_id"),
            brands: ids(brands?.hits, "ref_id"),
        };
    }

    /** A shopper-facing read through {@link meiliPost}; a missing index becomes {@link SearchIndexMissingError}. */
    private async read<T>(tenantId: bigint, path: string, body: unknown): Promise<T> {
        try {
            return await meiliPost<T>(this.host, this.apiKey, path, body, SEARCH_TIMEOUT_MS);
        } catch (error) {
            if (error instanceof MeiliReadError && error.code === "index_not_found") throw new SearchIndexMissingError(tenantId);
            throw error;
        }
    }

    async dropTenant(tenantId: bigint): Promise<void> {
        await this.client.deleteIndexIfExists(productIndexName(tenantId));
        await this.client.deleteIndexIfExists(taxonomyIndexName(tenantId));
    }
}

/** The Meilisearch engine, or `null` when `MEILISEARCH_HOST` / `MEILISEARCH_API_KEY` are unset. */
export function createMeiliEngine(): SearchEngine | null {
    const client = getMeilisearch();
    const host = env.get("MEILISEARCH_HOST");
    const apiKey = env.get("MEILISEARCH_API_KEY");
    if (!client || !host || !apiKey) return null;
    return new MeiliSearchEngine(client, host.includes("://") ? host : `http://${host}`, apiKey);
}
