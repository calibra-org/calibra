/**
 * The shared tag ledger (docs/performance.md §8.8): when each cache tag was last invalidated, so a
 * bust that reached ONE replica (the API's webhook) misses on EVERY replica, for all three handlers
 * (route shells, `'use cache'` components, `'use cache: remote'` data).
 *
 * Redis layout: hash `next:tags` (tag → JSON `{ stale?, expired? }`, ms) plus sorted set
 * `next:taglog` (member tag, score = time of its last change), so a sync pulls only what changed
 * since the previous one. Each process keeps a local mirror; reads never wait on Redis.
 *
 * Fail-open rules:
 * - a write that cannot reach Redis is applied locally and queued, then replayed on reconnect;
 * - a sync that fails leaves the mirror as it was; entries served from the in-process L1 are trusted
 *   for at most {@link L1_TRUST_MS} past the last good sync, after that they miss (the remote copy
 *   is gone with Redis anyway), so a replica cut off from the ledger cannot serve stale pages for long.
 */
import { configured, key, onReady, ready, readyClient, redis, reportError } from "./redis.mjs";

const G = globalThis;

/** How long L1 entries are trusted after the last successful ledger sync while Redis is unreachable. */
export const L1_TRUST_MS = 60_000;
/** Concurrent requests share one sync, and a sync younger than this is reused. */
const MIN_SYNC_INTERVAL_MS = 100;
/** Overlap between syncs, so a write stamped by a replica with a slightly slower clock is not skipped. */
const SYNC_OVERLAP_MS = 5_000;
/** Ledger rows older than the longest `expire` (the `reference` profile, 7 days) plus an hour are dropped. */
const PRUNE_AFTER_MS = (604_800 + 3_600) * 1_000;
const PRUNE_EVERY_MS = 60_000;

/**
 * @typedef {{ stale?: number, expired?: number }} TagState
 */

const STATE = (G.__calibraCacheLedgerState ??= {
    /** @type {Map<string, TagState>} */
    tags: new Map(),
    /** @type {Map<string, TagState>} writes that did not reach Redis yet */
    pending: new Map(),
    lastSync: 0,
    lastOk: 0,
    lastPrune: 0,
    /** @type {Promise<boolean> | null} */
    inflight: null,
    hooked: false,
});

if (!STATE.hooked) {
    STATE.hooked = true;
    onReady(() => replayPending());
}

function merge(a = {}, b = {}) {
    return {
        ...((a.stale ?? 0) || (b.stale ?? 0) ? { stale: Math.max(a.stale ?? 0, b.stale ?? 0) } : {}),
        ...((a.expired ?? 0) || (b.expired ?? 0) ? { expired: Math.max(a.expired ?? 0, b.expired ?? 0) } : {}),
    };
}

function parse(raw) {
    try {
        const value = JSON.parse(raw);
        return value && typeof value === "object" ? value : {};
    } catch {
        return {};
    }
}

/**
 * Pull the tags other replicas changed since the last sync. Called once per request by each
 * handler (`refreshTags`, the route-shell `get`); concurrent calls share one round trip. Returns
 * whether the mirror is current (always `true` without a shared store).
 */
export async function refresh() {
    if (!configured()) return true;
    const client = await readyClient();
    if (!client) return false;
    if (Date.now() - STATE.lastSync < MIN_SYNC_INTERVAL_MS) return true;
    STATE.inflight ??= (async () => {
        const startedAt = Date.now();
        try {
            const changed = await client.zrangebyscore(key("taglog"), Math.max(0, STATE.lastSync - SYNC_OVERLAP_MS), "+inf");
            if (changed.length > 0) {
                const values = await client.hmget(key("tags"), ...changed);
                changed.forEach((tag, i) => {
                    if (values[i]) STATE.tags.set(tag, merge(STATE.tags.get(tag), parse(values[i])));
                });
            }
            STATE.lastSync = startedAt;
            STATE.lastOk = startedAt;
            if (startedAt - STATE.lastPrune > PRUNE_EVERY_MS) void prune(client, startedAt);
            return true;
        } catch (error) {
            reportError("ledger sync", error);
            return false;
        } finally {
            STATE.inflight = null;
        }
    })();
    return STATE.inflight;
}

async function prune(client, now) {
    STATE.lastPrune = now;
    try {
        const cutoff = now - PRUNE_AFTER_MS;
        const old = await client.zrangebyscore(key("taglog"), 0, cutoff);
        if (old.length === 0) return;
        await client
            .multi()
            .hdel(key("tags"), ...old)
            .zremrangebyscore(key("taglog"), 0, cutoff)
            .exec();
        for (const tag of old) STATE.tags.delete(tag);
    } catch (error) {
        reportError("ledger prune", error);
    }
}

async function push(client, updates, now) {
    const multi = client.multi();
    multi.hset(key("tags"), Object.fromEntries([...updates].map(([tag, state]) => [tag, JSON.stringify(state)])));
    for (const tag of updates.keys()) multi.zadd(key("taglog"), now, tag);
    const results = await multi.exec();
    const failed = results?.find(([error]) => error);
    if (failed) throw failed[0];
}

async function replayPending() {
    if (STATE.pending.size === 0) return;
    const client = redis();
    if (!ready(client)) return;
    const updates = new Map(STATE.pending);
    STATE.pending.clear();
    try {
        await push(client, updates, Date.now());
    } catch (error) {
        for (const [tag, state] of updates) STATE.pending.set(tag, merge(STATE.pending.get(tag), state));
        reportError("ledger replay", error);
    }
}

/**
 * Record an invalidation: applied to the local mirror first (this replica misses at once), then to
 * Redis. `durations` absent = expire now (what the API's webhook sends: `{ expire: 0 }` arrives here
 * as `{ expire: 0 }`, also an immediate expiry); present = stale now, expired after `expire` seconds.
 * Returns `false` when the shared store is configured but the write did not reach it (it is queued
 * and replayed on reconnect); the webhook answers 503 then, so the API retries.
 */
export async function write(tags, durations) {
    const now = Date.now();
    const updates = new Map();
    for (const tag of tags) {
        const next = { ...STATE.tags.get(tag) };
        if (durations && durations.expire !== 0) {
            next.stale = now;
            if (durations.expire !== undefined) next.expired = now + durations.expire * 1_000;
        } else {
            next.expired = now;
        }
        STATE.tags.set(tag, next);
        updates.set(tag, next);
    }
    if (!configured() || updates.size === 0) return true;
    const client = await readyClient();
    if (!client) {
        for (const [tag, state] of updates) STATE.pending.set(tag, merge(STATE.pending.get(tag), state));
        return false;
    }
    /** Anything an earlier outage queued rides along. */
    for (const [tag, state] of STATE.pending) updates.set(tag, merge(state, updates.get(tag)));
    STATE.pending.clear();
    try {
        await push(client, updates, now);
        return true;
    } catch (error) {
        for (const [tag, state] of updates) STATE.pending.set(tag, merge(STATE.pending.get(tag), state));
        reportError("ledger write", error);
        return false;
    }
}

/** The latest expiry among `tags` that has already happened (0 when none). */
export function expiredAt(tags, now = Date.now()) {
    let max = 0;
    for (const tag of tags ?? []) {
        const expired = STATE.tags.get(tag)?.expired ?? 0;
        if (expired <= now && expired > max) max = expired;
    }
    return max;
}

/** The latest stale mark among `tags` (0 when none). */
export function staleAt(tags) {
    let max = 0;
    for (const tag of tags ?? []) max = Math.max(max, STATE.tags.get(tag)?.stale ?? 0);
    return max;
}

/**
 * What an entry stored at `timestamp` with `tags` is worth now: `"miss"` (a tag expired after it was
 * stored), `"stale"` (serve, refresh in the background) or `"fresh"`.
 */
export function verdict(tags, timestamp) {
    if (expiredAt(tags) > timestamp) return "miss";
    if (staleAt(tags) > timestamp) return "stale";
    return "fresh";
}

/** Whether entries kept in this process may still be served (see {@link L1_TRUST_MS}). */
export function l1Trusted(now = Date.now()) {
    if (!configured()) return true;
    return now - STATE.lastOk <= L1_TRUST_MS;
}

/** Tests only: forget every tag and sync mark. */
export function resetLedgerForTests() {
    STATE.tags.clear();
    STATE.pending.clear();
    STATE.lastSync = 0;
    STATE.lastOk = 0;
    STATE.lastPrune = 0;
    STATE.inflight = null;
}

/**
 * The surface the app bundle reaches through `globalThis` (it cannot import this file: Next loads the
 * handlers outside the bundle, so an import would be a second, empty copy). The revalidation webhook
 * awaits `write` to answer 503 when the shared ledger was not reached; the proxy's tenant lookup asks
 * `expiredAt` whether a shop was purged since it cached the shop.
 */
G.__calibraCacheLedger = { write, expiredAt, refresh };
