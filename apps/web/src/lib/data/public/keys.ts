/**
 * Canonical cache arguments for public list reads. A `'use cache'` key is the serialized arguments,
 * so two callers that spell the same query differently (key order, `undefined` fields) must produce
 * the same string, or the cache splits into duplicate entries. Pure, unit-tested.
 */

/** The deepest page a cached list may be (deeper pages are rare and go live, uncached). */
export const MAX_CACHED_PAGE = 50;

/** The largest page size a cached list may ask for. */
export const MAX_CACHED_LIMIT = 100;

type QueryValue = string | number | boolean | null | undefined | readonly (string | number)[];

/**
 * The query as a canonical JSON string: `undefined` / `null` fields dropped, keys sorted. Arrays
 * keep their order (the API reads them in order).
 */
export function canonicalKey(query: Readonly<Record<string, QueryValue>>): string {
    const entries = Object.entries(query)
        .filter(([, value]) => value !== undefined && value !== null)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return JSON.stringify(Object.fromEntries(entries));
}

/**
 * Whether a list query may be served from the shared cache. Free-text search is never cached (its
 * keys are unbounded and it moves to the search engine live), nor are price ranges (any number is a
 * new key), deep pages or oversized limits: each would let one visitor fill the cache with unique
 * entries that push out the pages every shopper reads.
 */
export function isCacheableList(query: Readonly<Record<string, QueryValue>>): boolean {
    if (typeof query.search === "string" && query.search.trim() !== "") return false;
    if (query.min_price !== undefined || query.max_price !== undefined) return false;
    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 20);
    if (!Number.isInteger(page) || page < 1 || page > MAX_CACHED_PAGE) return false;
    return Number.isInteger(limit) && limit >= 1 && limit <= MAX_CACHED_LIMIT;
}
