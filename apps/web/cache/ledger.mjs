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
 * - a sync that fails leaves the mirror as it was;
 * - fail closed on a lost ledger: the hash carries an epoch field ({@link EPOCH_FIELD}, a random id
 *   created with `HSETNX` by whichever replica first finds it missing) and every stored entry records
 *   the epoch it was written under. If `next:tags` is ever evicted or flushed, the next sync creates a
 *   new epoch and every entry written before it misses, so no replica serves data whose busts were lost; entries served from the in-process L1 are trusted
 *   for at most {@link L1_TRUST_MS} past the last good sync, after that they miss (the remote copy
 *   is gone with Redis anyway), so a replica cut off from the ledger cannot serve stale pages for long.
 */
import { randomBytes } from "node:crypto";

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
/** The field of `next:tags` holding the ledger's epoch (never a tag: tags start with `t:` or `_N_T_`). */
export const EPOCH_FIELD = "__epoch__";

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
    /** @type {string | null} the ledger epoch learned at the last good sync (`null` = not known yet) */
    epoch: null,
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
            STATE.epoch = await readEpoch(client);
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

/** The ledger's epoch, created (first writer wins) when the hash has none: a new or a lost ledger. */
async function readEpoch(client) {
    const current = await client.hget(key("tags"), EPOCH_FIELD);
    if (current) return current;
    await client.hsetnx(key("tags"), EPOCH_FIELD, randomBytes(12).toString("base64url"));
    const created = await client.hget(key("tags"), EPOCH_FIELD);
    if (!created) throw new Error("ledger epoch could not be created");
    return created;
}

/**
 * The epoch a new entry is stamped with: `""` without a shared store, the shared ledger's epoch
 * otherwise (synced first when this process does not know it yet), or `null` when it cannot be
 * learned: such an entry must not be written to Redis.
 */
export async function currentEpoch() {
    if (!configured()) return "";
    if (STATE.epoch === null) await refresh();
    return STATE.epoch;
}

/**
 * Whether an entry stamped with `entryEpoch` belongs to the ledger this process last synced. Without
 * a shared store every entry does; with one, an entry from another (lost) ledger, an unstamped entry
 * and anything read before the epoch is known all miss.
 */
export function epochMatches(entryEpoch) {
    if (!configured()) return true;
    return STATE.epoch !== null && entryEpoch === STATE.epoch;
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
 * What an entry stored at `timestamp` with `tags` under ledger epoch `entryEpoch` is worth now:
 * `"miss"` (another ledger's entry, or a tag expired after it was stored), `"stale"` (serve, refresh in the background) or `"fresh"`.
 */
export function verdict(tags, timestamp, entryEpoch) {
    if (!epochMatches(entryEpoch)) return "miss";
    if (expiredAt(tags) > timestamp) return "miss";
    if (staleAt(tags) > timestamp) return "stale";
    return "fresh";
}

/** Whether entries kept in this process may still be served (see {@link L1_TRUST_MS}). */
export function l1Trusted(now = Date.now()) {
    if (!configured()) return true;
    return now - STATE.lastOk <= L1_TRUST_MS;
}

/** How long a webhook delivery id is claimed in the shared store (the receiver's replay window). */
const DELIVERY_TTL_S = 600;

/**
 * Claim a revalidation delivery id across every replica (`SET next:rv:<id> 1 NX EX 600`): `true` when
 * this is its first arrival anywhere, `false` when another replica (or this one) already took it, and
 * `null` when the shared store is not configured or unreachable (the caller relies on its local guard).
 */
export async function claimDelivery(id) {
    if (!configured()) return null;
    const client = await readyClient();
    if (!client) return null;
    try {
        return (await client.set(key(`rv:${id}`), "1", "EX", DELIVERY_TTL_S, "NX")) === "OK";
    } catch (error) {
        reportError("delivery claim", error);
        return null;
    }
}

/** Give a claimed delivery id back (its delivery failed, so the sender's retry must be applied). */
export async function releaseDelivery(id) {
    const client = configured() ? redis() : null;
    if (!ready(client)) return;
    try {
        await client.del(key(`rv:${id}`));
    } catch (error) {
        reportError("delivery release", error);
    }
}

/** Tests only: forget every tag and sync mark. */
export function resetLedgerForTests() {
    STATE.tags.clear();
    STATE.pending.clear();
    STATE.lastSync = 0;
    STATE.lastOk = 0;
    STATE.lastPrune = 0;
    STATE.inflight = null;
    STATE.epoch = null;
}

/**
 * The surface the app bundle reaches through `globalThis` (it cannot import this file: Next loads the
 * handlers outside the bundle, so an import would be a second, empty copy). The revalidation webhook
 * awaits `write` to answer 503 when the shared ledger was not reached and claims each delivery id
 * across replicas (`claimDelivery`); the proxy's tenant lookup asks
 * `expiredAt` whether a shop was purged since it cached the shop.
 */
G.__calibraCacheLedger = { write, expiredAt, refresh, claimDelivery, releaseDelivery };
