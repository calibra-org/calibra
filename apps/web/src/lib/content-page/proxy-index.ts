/**
 * The machinery the proxy shares between the indexes it resolves content URLs against (the content
 * page index, `proxy-pages.ts`, and the blog's posts index, `lib/blog/proxy-posts.ts`): the signed
 * index request header and an in-process index cache per shop. Pure apart from the cache state, which
 * lives on `globalThis` (the proxy and the webhook route are separate bundles in one process).
 */

/**
 * `t=<unix s>,v1=<hex HMAC-SHA256>` over `t + "." + body`, keyed by `secret`, or `null` without a
 * secret (Web Crypto: proxy-safe). The API verifies it the same way as the revalidation webhook.
 */
export async function signedIndexHeader(body: string, nowSeconds: number, secret: string | undefined): Promise<string | null> {
    const key = secret?.trim();
    if (!key) return null;
    const encoder = new TextEncoder();
    const hmac = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = await crypto.subtle.sign("HMAC", hmac, encoder.encode(`${nowSeconds}.${body}`));
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `t=${nowSeconds},v1=${hex}`;
}

/** How long a cached index is fresh, how long it may serve stale through an outage, and how many shops it keeps. */
export const INDEX_TTL_MS = 60_000;
export const INDEX_STALE_MS = 24 * 3_600_000;
export const INDEX_MAX_SHOPS = 200;

interface IndexSlot<T> {
    index: T;
    at: number;
    /** What {@link IndexCacheOptions.sizeOf} measured (0 without a byte budget). */
    bytes: number;
}

/** A byte budget for an index cache, on top of the {@link INDEX_MAX_SHOPS} count. */
export interface IndexCacheOptions<T> {
    /** The most bytes all shops' cached indexes may take together. */
    maxBytes: number;
    /** An index's size in bytes, measured once when it is remembered. */
    sizeOf: (index: T) => number;
}

/** The UTF-8 size of an index's JSON: what the API sent, a fair proxy for what it holds in memory. */
export function jsonBytes(value: unknown): number {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

/** A per-shop index cache (see {@link createIndexCache}). */
export interface IndexCache<T> {
    /** The tags whose bust drops a shop's cached index. */
    tags(slug: string): string[];
    /** `fresh` within the TTL and not busted since, `stale` when it may only serve an outage, `undefined` when unusable. */
    cached(slug: string, now?: number): { index: T; fresh: boolean } | undefined;
    /**
     * Remember a shop's index (the least recently used shops go past {@link INDEX_MAX_SHOPS} or the
     * byte budget; the newest index always stays, even alone over budget).
     */
    remember(slug: string, index: T, now?: number): void;
    /** Drop a shop's cached index (the webhook, on a bust of one of {@link IndexCache.tags}). */
    forget(slug: string): void;
    /** Tests only. */
    clear(): void;
    /**
     * The cached index while fresh, else `fetchIndex()` (remembered on success), else a stale cached
     * one, else `null` (the proxy answers 503). `fetchIndex` returns `null` on any failure; that is
     * never cached.
     */
    load(slug: string, fetchIndex: () => Promise<T | null>, now?: number): Promise<T | null>;
}

function ledgerExpiredAt(tags: string[]): number {
    const ledger = (globalThis as { __raaytiCacheLedger?: { expiredAt(tags: string[]): number } }).__raaytiCacheLedger;
    return ledger ? ledger.expiredAt(tags) : 0;
}

/**
 * An index cache: one entry per shop, at most {@link INDEX_MAX_SHOPS} shops (least recently used goes
 * first). An entry is fresh for {@link INDEX_TTL_MS}; past that it is refetched, and when the API is
 * down a stale entry keeps serving for up to {@link INDEX_STALE_MS}. A bust of `t:{slug}` or
 * `t:{slug}:{kind}` drops it: on the replica that received the webhook directly (`forget`), on every
 * other one through the shared cache ledger. `globalKey` names the `globalThis` slot. With `budget`,
 * the least recently used shops also go while the cached indexes together pass `budget.maxBytes`.
 */
export function createIndexCache<T>(globalKey: string, kind: string, budget?: IndexCacheOptions<T>): IndexCache<T> {
    const G = globalThis as unknown as Record<string, Map<string, IndexSlot<T>> | undefined>;
    const slots = (): Map<string, IndexSlot<T>> => (G[globalKey] ??= new Map());
    const tags = (slug: string) => [`t:${slug}`, `t:${slug}:${kind}`];

    const cached = (slug: string, now: number = Date.now()) => {
        const map = slots();
        const slot = map.get(slug);
        if (!slot) return undefined;
        if (ledgerExpiredAt(tags(slug)) > slot.at) {
            map.delete(slug);
            return undefined;
        }
        const age = now - slot.at;
        if (age > INDEX_STALE_MS) {
            map.delete(slug);
            return undefined;
        }
        map.delete(slug);
        map.set(slug, slot);
        return { index: slot.index, fresh: age <= INDEX_TTL_MS };
    };

    const remember = (slug: string, index: T, now: number = Date.now()) => {
        const map = slots();
        map.delete(slug);
        map.set(slug, { index, at: now, bytes: budget ? budget.sizeOf(index) : 0 });
        let total = 0;
        for (const slot of map.values()) total += slot.bytes;
        while (map.size > 1 && (map.size > INDEX_MAX_SHOPS || (budget !== undefined && total > budget.maxBytes))) {
            const oldest = map.keys().next().value;
            if (oldest === undefined) break;
            total -= map.get(oldest)?.bytes ?? 0;
            map.delete(oldest);
        }
    };

    return {
        tags,
        cached,
        remember,
        forget: (slug) => void slots().delete(slug),
        clear: () => slots().clear(),
        async load(slug, fetchIndex, now = Date.now()) {
            const hit = cached(slug, now);
            if (hit?.fresh) return hit.index;
            const fetched = await fetchIndex();
            if (fetched !== null) {
                remember(slug, fetched, now);
                return fetched;
            }
            return hit?.index ?? null;
        },
    };
}
