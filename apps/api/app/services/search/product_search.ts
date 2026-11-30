import logger from "@adonisjs/core/services/logger";

import { recordStorefrontSearch } from "#services/metrics/domain_metrics";

import { searchEngine, type SuggestHits } from "./engine.js";
import { SearchIndexMissingError } from "./errors.js";
import { breakerAllows, markNotReady, readyGeneration, recordEngineFailure, recordEngineSuccess } from "./state.js";
import { queueSearchSync } from "./sync.js";

/**
 * The storefront's search entry points. Each returns `null` when Meilisearch cannot answer — not
 * configured, breaker open, the shop's index not built yet or missing, a timeout or an error — and
 * the caller then runs the Postgres `ILIKE` path, so search never fails because of the engine.
 */

/** Most product ids a search narrows a listing to (Meilisearch's `maxTotalHits`). */
export const SEARCH_ID_LIMIT = 1000;

/** A missing or unbuilt index asks for a rebuild at most this often per tenant and process. */
const REBUILD_REQUEST_INTERVAL_MS = 10 * 60_000;
const rebuildRequested = new Map<string, number>();

function requestRebuild(tenantId: bigint): void {
    const key = String(tenantId);
    const last = rebuildRequested.get(key) ?? 0;
    if (Date.now() - last < REBUILD_REQUEST_INTERVAL_MS) return;
    rebuildRequested.set(key, Date.now());
    queueSearchSync(tenantId, { productIds: [], taxonomy: false, full: true });
}

/** Specs: forget rebuild requests. */
export function resetRebuildRequests(): void {
    rebuildRequested.clear();
}

async function ask<T>(tenantId: bigint, kind: "search" | "suggest", run: () => Promise<T>): Promise<T | null> {
    const engine = searchEngine();
    if (engine === null || !breakerAllows()) {
        if (engine !== null) recordStorefrontSearch("fallback", kind);
        return null;
    }
    if ((await readyGeneration(tenantId)) === null) {
        requestRebuild(tenantId);
        recordStorefrontSearch("fallback", kind);
        return null;
    }
    try {
        const result = await run();
        recordEngineSuccess();
        recordStorefrontSearch("meilisearch", kind);
        return result;
    } catch (error) {
        if (error instanceof SearchIndexMissingError) {
            await markNotReady(tenantId).catch(() => undefined);
            requestRebuild(tenantId);
        } else {
            recordEngineFailure();
            logger.warn({ err: error, tenant_id: String(tenantId) }, "search engine failed; answering from Postgres");
        }
        recordStorefrontSearch("fallback", kind);
        return null;
    }
}

/**
 * Product ids matching `query` (folded) in the tenant's index, most relevant first, or `null` to fall
 * back. `tenantId` must be the request's resolved tenant (`currentTenantId()`).
 */
export function searchProductIds(tenantId: bigint, query: string): Promise<number[] | null> {
    return ask(tenantId, "search", () => searchEngine()!.searchProductIds(tenantId, query, SEARCH_ID_LIMIT));
}

/** Suggestion hits for `query` (folded), or `null` to fall back. */
export function suggestHits(
    tenantId: bigint,
    query: string,
    limits: { products: number; categories: number; brands: number },
): Promise<SuggestHits | null> {
    return ask(tenantId, "suggest", () => searchEngine()!.suggest(tenantId, query, limits));
}
