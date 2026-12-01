/**
 * The incremental `cacheHandler` (Next's route cache: each shop URL's prerendered shell, HTML plus
 * RSC segments), shared through Redis so every replica serves the shell another one rendered
 * (docs/performance.md §8.8).
 *
 * - Keys: `next:isr:{BUILD_ID}:{opaque key}`. The build id keeps a new deploy from serving shells
 *   that reference the previous build's client chunks.
 * - Value: gzip (level 1) of `v8.serialize({ value, lastModified, cacheControl, tags })`, TTL = the
 *   entry's `expire` (default one hour).
 * - Every read checks the shared tag ledger first: an entry whose tag was busted after it was stored
 *   is a miss, whichever replica received the bust.
 * - Optimized images never come here (`images.customCacheHandler` is off): they stay on the
 *   `.next/cache` volume.
 * - A not-found or error render (status ≥ 400) never reaches Redis: it is kept in-process for a
 *   minute (`quota.mjs`), so unknown URLs cannot fill the shared store. Every shared write also counts
 *   against its shop's hourly byte budget, and records the ledger epoch it was written under.
 * - Fails open: any Redis error is a miss or a no-op, never a render error.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import v8 from "node:v8";
import zlib from "node:zlib";

import { l1 } from "./l1.mjs";
import { currentEpoch, l1Trusted, refresh, verdict, write } from "./ledger.mjs";
import { admitShared, isLocalRender, localOnlyStore, readLocalOnly, storeLocalOnly } from "./quota.mjs";
import { key, metrics, readyClient, redis, reportError } from "./redis.mjs";

const G = globalThis;
const DEFAULT_TTL_S = 3_600;
const MAX_TTL_S = 7 * 86_400;
const TAGS_HEADER = "x-next-cache-tags";

function buildId(serverDistDir) {
    if (G.__calibraCacheBuildId) return G.__calibraCacheBuildId;
    try {
        G.__calibraCacheBuildId = readFileSync(path.join(serverDistDir, "..", "BUILD_ID"), "utf8").trim();
    } catch {
        G.__calibraCacheBuildId = "unknown";
    }
    return G.__calibraCacheBuildId;
}

/** The tags a stored route value carries: its `x-next-cache-tags` header plus the context's tags. */
export function entryTags(data, ctxTags) {
    const header = data?.headers?.[TAGS_HEADER];
    const fromHeader = typeof header === "string" ? header.split(",").filter(Boolean) : [];
    return [...new Set([...fromHeader, ...(Array.isArray(ctxTags) ? ctxTags : [])])];
}

/** Serialize an envelope for Redis. */
export function packEnvelope(envelope) {
    return zlib.gzipSync(v8.serialize(envelope), { level: 1 });
}

/** {@link packEnvelope} reversed; `null` for anything that does not decode. */
export function unpackEnvelope(raw) {
    try {
        const envelope = v8.deserialize(zlib.gunzipSync(raw));
        return envelope && typeof envelope === "object" && "value" in envelope ? envelope : null;
    } catch {
        return null;
    }
}

/**
 * When each key was last read: a render that follows a read starts no earlier than it. A shell is
 * stamped with that time, not with the time it was stored, so a bust that lands WHILE a render is
 * still running (it read the data before the bust) leaves the stored shell older than the bust: the
 * next read misses instead of serving pre-bust content as new. Bounded: entries go on `set`, and
 * anything older than a minute is dropped.
 */
const READ_AT = (G.__calibraCacheReadAt ??= new Map());
let lastSweep = 0;

function noteRead(cacheKey, now) {
    READ_AT.set(cacheKey, now);
    if (now - lastSweep > 60_000) {
        lastSweep = now;
        for (const [key, at] of READ_AT) if (now - at > 60_000) READ_AT.delete(key);
    }
}

/** The stamp for a shell stored now: the time of the read that started its render, if any. */
export function renderStartedAt(cacheKey, now = Date.now()) {
    const at = READ_AT.get(cacheKey);
    READ_AT.delete(cacheKey);
    return at !== undefined && at <= now ? at : now;
}

function ttlOf(ctx) {
    const expire = ctx?.cacheControl?.expire;
    if (typeof expire === "number" && Number.isFinite(expire) && expire > 0) return Math.min(Math.ceil(expire), MAX_TTL_S);
    return DEFAULT_TTL_S;
}

export default class CalibraRouteCache {
    constructor(ctx) {
        this.buildId = buildId(ctx?.serverDistDir ?? ".next/server");
        /** Connect as the handler loads, so the first request already finds the shared store. */
        redis();
    }

    localKey(cacheKey) {
        return `isr:${this.buildId}:${cacheKey}`;
    }

    /** An envelope as Next wants it, or `null` when one of its tags was busted after it was stored. */
    serve(envelope) {
        if (verdict(envelope.tags ?? [], envelope.lastModified, envelope.epoch) === "miss") {
            metrics().tagMisses += 1;
            return null;
        }
        metrics().hits += 1;
        return { value: envelope.value, lastModified: envelope.lastModified, cacheControl: envelope.cacheControl };
    }

    async get(cacheKey) {
        noteRead(cacheKey, Date.now());
        await refresh();
        const local = l1Trusted() ? l1().get(this.localKey(cacheKey)) : undefined;
        if (local) {
            const served = this.serve(local);
            if (served) return served;
            /** Busted here, but another replica may already have stored the fresh shell: ask Redis. */
            l1().delete(this.localKey(cacheKey));
        }
        const localOnly = readLocalOnly(this.localKey(cacheKey));
        if (localOnly) {
            const served = this.serve(localOnly);
            if (served) return served;
        }
        const client = await readyClient();
        if (!client) {
            metrics().misses += 1;
            return null;
        }
        try {
            const raw = await client.getBuffer(key(this.localKey(cacheKey)));
            const envelope = raw ? unpackEnvelope(raw) : null;
            if (!envelope) {
                metrics().misses += 1;
                return null;
            }
            const served = this.serve(envelope);
            if (served) l1().set(this.localKey(cacheKey), envelope, raw.byteLength * 4);
            return served;
        } catch (error) {
            reportError("route get", error);
            return null;
        }
    }

    async set(cacheKey, data, ctx) {
        const local = this.localKey(cacheKey);
        try {
            if (!data) {
                l1().delete(local);
                localOnlyStore().delete(local);
                const client = await readyClient();
                if (client) await client.del(key(local));
                return;
            }
            const envelope = {
                value: data,
                lastModified: renderStartedAt(cacheKey),
                cacheControl: ctx?.cacheControl,
                tags: entryTags(data, ctx?.tags),
                epoch: await currentEpoch(),
            };
            const packed = packEnvelope(envelope);
            metrics().sets += 1;
            if (isLocalRender(data)) {
                storeLocalOnly(local, envelope, packed.byteLength * 4);
                return;
            }
            l1().set(local, envelope, packed.byteLength * 4);
            const client = envelope.epoch !== null ? await readyClient() : null;
            if (client && (await admitShared(client, envelope.tags, packed.byteLength))) {
                await client.set(key(local), packed, "EX", ttlOf(ctx));
            }
        } catch (error) {
            reportError("route set", error);
        }
    }

    async revalidateTag(tags, durations) {
        await write(Array.isArray(tags) ? tags : [tags], durations);
    }

    resetRequestCache() {}
}
