/**
 * The `'use cache'` handler shape (`cacheHandlers.*`, Next's `CacheHandler` interface), shared by the
 * `remote` handler (L1 → Redis) and the `default` handler (L1 only). Both answer from the shared tag
 * ledger, so a bust on any replica reaches them all (docs/performance.md §8.8).
 *
 * Stored form in Redis: one buffer, a JSON meta line (`tags`, `stale`, `timestamp`, `expire`,
 * `revalidate`, `epoch`: the ledger epoch it was written under) then the value bytes, with a TTL of the entry's `expire`. Next's cache key already
 * holds the build id, the function id and the serialized arguments, so it carries the tenant.
 * An entry tagged `calibra:local-only` (a loader's "not found") never reaches Redis, and every shared
 * write counts against its shop's hourly byte budget (`quota.mjs`).
 */
import { l1 } from "./l1.mjs";
import { currentEpoch, l1Trusted, expiredAt, refresh, verdict, write } from "./ledger.mjs";
import { admitShared, isLocalOnlyTags, readLocalOnly, storeLocalOnly } from "./quota.mjs";
import { key, metrics, readyClient, redis, reportError } from "./redis.mjs";

/** Entries without a finite `expire` still get a TTL, so nothing lives in Redis forever. */
const FALLBACK_TTL_S = 86_400;

function streamOf(bytes) {
    return new ReadableStream({
        start(controller) {
            controller.enqueue(bytes);
            controller.close();
        },
    });
}

/** Encode an entry for Redis: meta line + value bytes. */
export function encodeEntry(meta, value) {
    return Buffer.concat([Buffer.from(`${JSON.stringify(meta)}\n`), Buffer.from(value)]);
}

/** Decode {@link encodeEntry}; `null` for anything malformed (treated as a miss). */
export function decodeEntry(raw) {
    const newline = raw.indexOf(10);
    if (newline < 0) return null;
    try {
        const meta = JSON.parse(raw.subarray(0, newline).toString("utf8"));
        if (!Array.isArray(meta.tags) || typeof meta.timestamp !== "number") return null;
        return { meta, value: new Uint8Array(raw.subarray(newline + 1)) };
    } catch {
        return null;
    }
}

/** The entry as Next wants it, or `undefined` when a tag (or soft tag) was busted after it was stored. */
function serve(meta, value, softTags) {
    const state = verdict(meta.tags, meta.timestamp, meta.epoch);
    if (state === "miss" || expiredAt(softTags) > meta.timestamp) {
        metrics().tagMisses += 1;
        return undefined;
    }
    metrics().hits += 1;
    return { ...meta, revalidate: state === "stale" ? -1 : meta.revalidate, value: streamOf(value) };
}

/**
 * @param {{ namespace: string, shared: boolean }} options `shared` = also store in Redis (`remote`).
 */
export function createUseCacheHandler({ namespace, shared }) {
    /** @type {Map<string, Promise<void>>} */
    const pendingSets = new Map();
    const localKey = (cacheKey) => `${namespace}:${cacheKey}`;
    /** Connect as the handler loads, so the first request already finds the shared store. */
    if (shared) redis();
    const remoteKey = (cacheKey) => key(`${namespace}:${cacheKey}`);

    return {
        async get(cacheKey, softTags) {
            const pending = pendingSets.get(cacheKey);
            if (pending) await pending;
            const local = l1Trusted() ? l1().get(localKey(cacheKey)) : undefined;
            if (local) {
                const served = serve(local.meta, local.value, softTags);
                if (served) return served;
                /** Busted here, but another replica may already have stored the fresh entry: ask Redis. */
                l1().delete(localKey(cacheKey));
            }
            const localOnly = readLocalOnly(localKey(cacheKey));
            if (localOnly) {
                const served = serve(localOnly.meta, localOnly.value, softTags);
                if (served) return served;
            }
            const client = shared ? await readyClient() : null;
            if (!client) {
                metrics().misses += 1;
                return undefined;
            }
            try {
                const raw = await client.getBuffer(remoteKey(cacheKey));
                const entry = raw ? decodeEntry(raw) : null;
                if (!entry) {
                    metrics().misses += 1;
                    return undefined;
                }
                const served = serve(entry.meta, entry.value, softTags);
                if (served) l1().set(localKey(cacheKey), entry, entry.value.byteLength + 256);
                return served;
            } catch (error) {
                reportError("get", error);
                return undefined;
            }
        },

        async set(cacheKey, pendingEntry) {
            let done;
            pendingSets.set(
                cacheKey,
                new Promise((resolve) => {
                    done = resolve;
                }),
            );
            try {
                const entry = await pendingEntry;
                const value = new Uint8Array(await new Response(entry.value).arrayBuffer());
                const epoch = await currentEpoch();
                const meta = {
                    tags: entry.tags,
                    stale: entry.stale,
                    timestamp: entry.timestamp,
                    expire: entry.expire,
                    revalidate: entry.revalidate,
                    epoch,
                };
                metrics().sets += 1;
                if (isLocalOnlyTags(entry.tags)) {
                    storeLocalOnly(localKey(cacheKey), { meta, value }, value.byteLength + 256);
                    return;
                }
                l1().set(localKey(cacheKey), { meta, value }, value.byteLength + 256);
                const client = shared && epoch !== null ? await readyClient() : null;
                if (client && (await admitShared(client, entry.tags, value.byteLength))) {
                    const ttl = Number.isFinite(entry.expire) ? Math.max(1, Math.ceil(entry.expire)) : FALLBACK_TTL_S;
                    await client.set(remoteKey(cacheKey), encodeEntry(meta, value), "EX", ttl);
                }
            } catch (error) {
                reportError("set", error);
            } finally {
                pendingSets.delete(cacheKey);
                done();
            }
        },

        async refreshTags() {
            await refresh();
        },

        async getExpiration(tags) {
            return expiredAt(tags);
        },

        async updateTags(tags, durations) {
            await write(tags, durations);
        },
    };
}
