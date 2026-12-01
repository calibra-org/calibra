/**
 * The one Redis connection the storefront's cache handlers share per process (docs/performance.md
 * §8.8). Loaded by Next outside the app bundle, so it is plain ESM and keeps its state on
 * `globalThis` (the three handlers and the webhook route may each get their own module instance).
 *
 * Configured by `CACHE_REDIS_URL` (the dedicated `cache-redis`, `volatile-lru`, password protected). Without it every
 * handler runs in-process only: still correct for one replica, which is what dev and tests use.
 *
 * The client fails fast and never blocks a render: no offline queue (a command while disconnected
 * rejects at once), no per-command retry, a 250 ms command timeout. Reconnects run in the background.
 */
import Redis from "ioredis";

const G = globalThis;

/** Process-wide state: the client, the error throttle and the counters `/api/health` can read. */
const STATE = (G.__calibraCacheRedis ??= {
    client: undefined,
    createdAt: 0,
    override: undefined,
    lastErrorLog: 0,
    readyHooks: [],
    metrics: { redisErrors: 0, hits: 0, misses: 0, tagMisses: 0, sets: 0 },
});

/** Every key this layer writes starts with this prefix (`CACHE_REDIS_PREFIX`, default `next:`). */
export const PREFIX = process.env.CACHE_REDIS_PREFIX || "next:";

/** A full key for a suffix (`isr:…`, `uc:…`, `tags`, `taglog`). */
export function key(suffix) {
    return `${PREFIX}${suffix}`;
}

/** The counters (`calibra_web_cache_redis_errors_total` and friends) for the metrics follow-up. */
export function metrics() {
    return STATE.metrics;
}

/** Whether a shared store is configured at all (otherwise every handler is in-process only). */
export function configured() {
    return STATE.override !== undefined ? STATE.override !== null : Boolean(process.env.CACHE_REDIS_URL);
}

/**
 * Log a Redis failure at most once per 5 s per process and count it. Never throws: a cache that is
 * down is a slower page, never a broken one.
 */
export function reportError(where, error) {
    STATE.metrics.redisErrors += 1;
    const now = Date.now();
    if (now - STATE.lastErrorLog < 5_000) return;
    STATE.lastErrorLog = now;
    console.warn(`[cache] redis ${where} failed (serving without the shared cache): ${error?.message ?? error}`);
}

/** Run `hook` every time the connection becomes ready (the ledger replays its pending tags). */
export function onReady(hook) {
    STATE.readyHooks.push(hook);
}

function create() {
    const commandTimeout = Number(process.env.CACHE_REDIS_TIMEOUT_MS) || 250;
    const client = new Redis(process.env.CACHE_REDIS_URL, {
        enableOfflineQueue: false,
        maxRetriesPerRequest: 0,
        commandTimeout,
        connectTimeout: 1_000,
        retryStrategy: (times) => Math.min(times * 200, 2_000),
        lazyConnect: false,
    });
    client.on("error", (error) => reportError("connection", error));
    client.on("ready", () => {
        for (const hook of STATE.readyHooks) {
            Promise.resolve()
                .then(hook)
                .catch((error) => reportError("ready hook", error));
        }
    });
    return client;
}

/** The shared client, or `null` when no `CACHE_REDIS_URL` is configured. */
export function redis() {
    if (STATE.override !== undefined) return STATE.override;
    if (!process.env.CACHE_REDIS_URL) return null;
    if (!STATE.client) {
        STATE.client = create();
        STATE.createdAt = Date.now();
    }
    return STATE.client;
}

/** Whether the client can take a command right now (fail fast instead of waiting). */
export function ready(client) {
    return client !== null && client !== undefined && client.status === "ready";
}

/** How long after the client is created a command may wait for the first connection. */
const STARTUP_GRACE_MS = 2_000;
const CONNECTING = new Set(["wait", "connecting", "connect", "reconnecting"]);

/**
 * The client when it can take a command, else `null`. Right after the process starts (the first
 * {@link STARTUP_GRACE_MS}), a command waits for the first connection instead of missing: otherwise a
 * fresh replica renders everything itself although its peers already cached it. Later, a dropped
 * connection never makes a render wait.
 */
export async function readyClient() {
    const client = redis();
    if (!client) return null;
    if (client.status === "ready") return client;
    const left = STARTUP_GRACE_MS - (Date.now() - STATE.createdAt);
    if (left <= 0 || !CONNECTING.has(client.status) || typeof client.once !== "function") return null;
    await new Promise((resolve) => {
        const timer = setTimeout(resolve, left);
        client.once("ready", () => {
            clearTimeout(timer);
            resolve();
        });
    });
    return client.status === "ready" ? client : null;
}

/**
 * Tests only: replace the client (`null` = no shared store, `undefined` = back to the env), and reset
 * the counters.
 */
export function setRedisForTests(client) {
    STATE.override = client;
    STATE.metrics = { redisErrors: 0, hits: 0, misses: 0, tagMisses: 0, sets: 0 };
    STATE.readyHooks = [];
}
