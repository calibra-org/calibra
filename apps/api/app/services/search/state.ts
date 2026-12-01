import cache from "@adonisjs/cache/services/main";

import { CacheKeys } from "#services/cache_keys";

/**
 * Per-tenant readiness and a process-wide circuit breaker for the storefront search.
 *
 * **Readiness.** A tenant's Meilisearch indexes are trusted only after one complete reindex
 * (`search:reindex`, or the rebuild a missing index triggers) has stamped its generation here. Until
 * then every search for that shop runs on Postgres, and incremental upserts are skipped (they would
 * create a half-filled index that answers with a handful of products). Stored in the cache's Redis
 * tier with no TTL, so every API process agrees.
 *
 * **Breaker.** Three consecutive engine failures (timeout, network, 5xx) open it for 30 s: searches go
 * straight to Postgres instead of each waiting out the timeout. The first call after the pause is a
 * trial; success closes it.
 */

export async function readyGeneration(tenantId: bigint): Promise<number | null> {
    try {
        const value = await cache.get<number>({ key: CacheKeys.search.ready(tenantId) });
        return typeof value === "number" && value > 0 ? value : null;
    } catch {
        return null;
    }
}

export async function markReady(tenantId: bigint, generation: number): Promise<void> {
    await cache.set({ key: CacheKeys.search.ready(tenantId), value: generation, ttl: null });
}

export async function markNotReady(tenantId: bigint): Promise<void> {
    await cache.delete({ key: CacheKeys.search.ready(tenantId) });
}

export const BREAKER_THRESHOLD = 3;
export const BREAKER_OPEN_MS = 30_000;

let failures = 0;
let openUntil = 0;

/** Whether the engine may be asked now (closed, or open long enough for a trial call). */
export function breakerAllows(now = Date.now()): boolean {
    return now >= openUntil;
}

export function recordEngineSuccess(): void {
    failures = 0;
    openUntil = 0;
}

export function recordEngineFailure(now = Date.now()): void {
    failures += 1;
    if (failures >= BREAKER_THRESHOLD) openUntil = now + BREAKER_OPEN_MS;
}

/** Specs: close the breaker. */
export function resetBreaker(): void {
    failures = 0;
    openUntil = 0;
}
