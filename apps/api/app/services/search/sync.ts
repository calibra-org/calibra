import { TenantCoalescer } from "#services/tenant_coalescer";

import { searchEngine } from "./engine.js";

/** One tenant's pending search work. */
export interface SearchChange {
    productIds: number[];
    taxonomy: boolean;
    full?: boolean;
}

/** Product ids above this in one window become a full reindex (a bulk import, a big bulk edit). */
const FULL_REINDEX_ABOVE = 2000;

/**
 * After-commit search sync: `CacheInvalidation` queues the product ids (or a taxonomy change) a
 * committed write touched; writes for one tenant within 250 ms are merged and handed to
 * `SearchIndexJob` (the `default` queue, retried with backoff), which reads the rows back from
 * Postgres and upserts / deletes their documents. A no-op when Meilisearch is not configured.
 */
const coalescer = new TenantCoalescer<SearchChange & { ids: Set<number> }>({
    name: "search sync",
    windowMs: () => 250,
    empty: () => ({ productIds: [], ids: new Set<number>(), taxonomy: false, full: false }),
    merge: (into, next) => {
        for (const id of next.ids) into.ids.add(id);
        into.taxonomy ||= next.taxonomy;
        into.full ||= next.full ?? false;
        return into;
    },
    flush: async (tenantId, change) => {
        const productIds = [...change.ids];
        const full = change.full === true || productIds.length > FULL_REINDEX_ABOVE;
        const { default: SearchIndexJob } = await import("#jobs/search_index_job");
        await SearchIndexJob.dispatch({
            tenantId: String(tenantId),
            productIds: full ? [] : productIds,
            taxonomy: change.taxonomy,
            full,
        });
    },
});

/** Queue search work for a tenant (call after commit). */
export function queueSearchSync(tenantId: string | number | bigint, change: SearchChange): void {
    if (searchEngine() === null) return;
    if (change.productIds.length === 0 && !change.taxonomy && !change.full) return;
    coalescer.add(tenantId, { ...change, ids: new Set(change.productIds) });
}

/** Flush every pending window now and wait (specs, commands). */
export function drainSearchSync(): Promise<void> {
    return coalescer.drain();
}

/** Drop pending windows (specs). */
export function resetSearchSync(): void {
    coalescer.clear();
}
