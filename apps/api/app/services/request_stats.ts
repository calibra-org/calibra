import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request counters the access log and the response headers read: how many cache reads the
 * request made and how many of them had to run their factory (a miss). Carried by
 * `AsyncLocalStorage` so the cache hook (`#start/cache_hooks`) can count without a handle on the
 * HTTP context.
 */
export interface RequestStats {
    cacheHits: number;
    cacheMisses: number;
    /** The tenant transaction was opened (always true for an eager request; false on a lazy all-hit request). */
    trxOpened: boolean;
    tenantId: bigint | null;
}

const storage = new AsyncLocalStorage<RequestStats>();

export function newRequestStats(): RequestStats {
    return { cacheHits: 0, cacheMisses: 0, trxOpened: false, tenantId: null };
}

export function runWithRequestStats<T>(stats: RequestStats, fn: () => T): T {
    return storage.run(stats, fn);
}

/** The active request's counters, or `undefined` outside a request (jobs, commands). */
export function currentRequestStats(): RequestStats | undefined {
    return storage.getStore();
}

/** `hit` when every cache read was served from the cache, `miss` when any ran its factory, `none` without reads. */
export function cacheOutcome(stats: Pick<RequestStats, "cacheHits" | "cacheMisses">): "hit" | "miss" | "none" {
    if (stats.cacheMisses > 0) return "miss";
    return stats.cacheHits > 0 ? "hit" : "none";
}
