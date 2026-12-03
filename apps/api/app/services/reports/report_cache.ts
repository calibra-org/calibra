import cache from "@adonisjs/cache/services/main";
import type { HttpContext } from "@adonisjs/core/http";

/**
 * The cached read behind every admin report (Analytics, the dashboard, the regional map), with the
 * one supported way to ask for fresh numbers: `?fresh=1` (or `true`). The Analytics toolbar's
 * refresh sends it.
 *
 * - A normal read is `cache.getOrSet` as before: served from the cache until the TTL or a tag bust.
 * - A fresh read recomputes and REPLACES the entry (`forceFresh`), so the next normal read is fresh
 *   too and a report's `generated_at` moves.
 * - Fresh reads are coalesced per cache key, and every key carries the tenant: at most one
 *   recompute per key every {@link FRESH_COALESCE_MS}. Inside that window a fresh read is served the
 *   entry the last one just wrote, and concurrent fresh reads in one process share one recompute.
 *   The window's marker lives in the cache itself (L2 + bus), so it holds across API processes.
 */

type ReportCacheOptions<T> = Parameters<typeof cache.getOrSet<T>>[0];

/** The shortest gap between two recomputes of one report key (one shop, one window, one locale). */
export const FRESH_COALESCE_MS = 10_000;

/** Fresh recomputes in flight in this process, by cache key. */
const inflight = new Map<string, Promise<unknown>>();

let clock: () => number = () => Date.now();

/** Test seam: replaces the clock the coalescing window reads (pass nothing to restore `Date.now`). */
export function setReportCacheClock(next?: () => number): void {
    clock = next ?? (() => Date.now());
}

/** The query flag that asks for fresh numbers: `fresh=1` or `fresh=true`; anything else is a normal read. */
export function wantsFresh(request: Pick<HttpContext["request"], "input">): boolean {
    const value: unknown = request.input("fresh");
    return value === "1" || value === "true" || value === 1 || value === true;
}

const markerKey = (key: string) => `${key}:fresh-at`;

/**
 * `cache.getOrSet` for a report, honouring a fresh request (see the module note). `fresh` is the
 * caller's parsed flag; {@link getOrSetReport} reads it off the request.
 */
export async function getOrSetFresh<T>(fresh: boolean, options: ReportCacheOptions<T>): Promise<T> {
    if (!fresh) return cache.getOrSet<T>(options);

    const running = inflight.get(options.key);
    if (running) return running as Promise<T>;

    /** Registered before the first await, so a second fresh read in this process joins this one. */
    const run = (async () => {
        const lastAt = await cache.get<number>({ key: markerKey(options.key) });
        if (typeof lastAt === "number" && clock() - lastAt < FRESH_COALESCE_MS) {
            return cache.getOrSet<T>(options);
        }
        await cache.set({ key: markerKey(options.key), value: clock(), ttl: FRESH_COALESCE_MS * 2, grace: false });
        return cache.getOrSet<T>({ ...options, forceFresh: true });
    })();
    inflight.set(options.key, run);
    try {
        return await run;
    } finally {
        inflight.delete(options.key);
    }
}

/** A report endpoint's cached read: {@link getOrSetFresh} with the request's `fresh` flag. */
export function getOrSetReport<T>(ctx: Pick<HttpContext, "request">, options: ReportCacheOptions<T>): Promise<T> {
    return getOrSetFresh(wantsFresh(ctx.request), options);
}
