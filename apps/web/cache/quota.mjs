/**
 * Guards on what may be written to the SHARED store (docs/performance.md §8.8). Redis is one budget
 * for every shop, so nothing a visitor can mint without limit may land there:
 *
 * - **Local-only entries.** A redirect, not-found or error render (route status 300–399 or ≥ 400) and a `'use cache'` entry tagged
 *   {@link LOCAL_ONLY_TAG} (a loader's "no such slug" answer) stay in a small in-process store for
 *   {@link LOCAL_ONLY_TTL_MS}: an unknown URL costs this replica one render a minute, never a shared
 *   entry that pushes real pages out.
 * - **A byte budget per shop per hour.** Every shared write is counted against its shop
 *   (`next:quota:{slug}:{hour}`, `INCRBY` of the entry's size); past `CACHE_SHOP_QUOTA_MB` (default 64)
 *   the entry is kept in-process only until the hour turns. One shop, or someone crawling it with
 *   endless distinct URLs, can therefore never evict every other shop's pages.
 */
import { ByteLru } from "./l1.mjs";
import { key, metrics, reportError } from "./redis.mjs";

const G = globalThis;

/** The tag a loader adds to an entry that must never be shared (e.g. a cached "not found"). */
export const LOCAL_ONLY_TAG = "calibra:local-only";

/** How long a local-only entry is served. */
export const LOCAL_ONLY_TTL_MS = 60_000;

const HOUR_MS = 3_600_000;

/** The per-process store of local-only entries: small and separate, so a flood of them never evicts the L1. */
export function localOnlyStore() {
    G.__calibraCacheLocalOnly ??= new ByteLru(8 * 1024 * 1024);
    return G.__calibraCacheLocalOnly;
}

/** A local-only entry if it is still young enough, else `undefined` (and it is dropped). */
export function readLocalOnly(localKey, now = Date.now()) {
    const slot = localOnlyStore().get(localKey);
    if (!slot) return undefined;
    if (now - slot.storedAt > LOCAL_ONLY_TTL_MS) {
        localOnlyStore().delete(localKey);
        return undefined;
    }
    return slot.entry;
}

/** Keep an entry in this process only. */
export function storeLocalOnly(localKey, entry, bytes, now = Date.now()) {
    localOnlyStore().set(localKey, { entry, storedAt: now }, bytes);
}

/**
 * Whether a route value is a render that must not be shared: a redirect (3xx: whatever path a
 * visitor typed can mint one), a 404 or an error page. Only a 200-class render may reach Redis.
 */
export function isLocalRender(value) {
    return Boolean(value) && typeof value.status === "number" && value.status >= 300;
}

/** Whether a `'use cache'` entry's tags mark it local-only. */
export function isLocalOnlyTags(tags) {
    return Array.isArray(tags) && tags.includes(LOCAL_ONLY_TAG);
}

/** The shop an entry belongs to: the slug of its root tag `t:{slug}`, or `null` when it has none. */
export function shopOf(tags) {
    for (const tag of tags ?? []) {
        const match = /^t:([a-z0-9-]{1,40}|__shell__)$/.exec(tag);
        if (match) return match[1];
    }
    return null;
}

function quotaBytes() {
    const mb = Number(process.env.CACHE_SHOP_QUOTA_MB);
    return (Number.isFinite(mb) && mb > 0 ? mb : 64) * 1024 * 1024;
}

/**
 * Count `bytes` against the entry's shop for this hour and say whether it may go to Redis. Entries
 * without a shop tag share one `_` budget. A failed count is a "no" (the entry stays in-process).
 */
export async function admitShared(client, tags, bytes, now = Date.now()) {
    const counter = key(`quota:${shopOf(tags) ?? "_"}:${Math.floor(now / HOUR_MS)}`);
    try {
        const results = await client.multi().incrby(counter, bytes).expire(counter, 3_700).exec();
        const used = Number(results?.[0]?.[1]);
        if (!Number.isFinite(used)) return false;
        if (used > quotaBytes()) {
            metrics().quotaDenied = (metrics().quotaDenied ?? 0) + 1;
            return false;
        }
        return true;
    } catch (error) {
        reportError("quota", error);
        return false;
    }
}
