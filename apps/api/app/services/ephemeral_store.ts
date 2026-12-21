import env from "#start/env";

/**
 * Short-lived keyed values that must be shared by every API process and must expire on their own:
 * "seen this member today" markers, single-use re-auth tokens. Backed by Redis when
 * `LIMITER_STORE=redis` (dev, spin, production) and by an in-process map otherwise (Japa), the same
 * switch the limiter and lock stores follow, so a test never needs a Redis server.
 *
 * Values are strings; callers serialize anything richer. Every operation is atomic on Redis
 * (`SET … NX EX`, `GETDEL`).
 */
interface Entry {
    value: string;
    expiresAt: number;
}

const memory = new Map<string, Entry>();

function redisBacked(): boolean {
    return env.get("LIMITER_STORE") === "redis";
}

async function redis() {
    const { default: service } = await import("@adonisjs/redis/services/main");
    return service;
}

function liveEntry(key: string, now = Date.now()): Entry | null {
    const entry = memory.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now) {
        memory.delete(key);
        return null;
    }
    return entry;
}

function sweep(now = Date.now()): void {
    if (memory.size < 10_000) return;
    for (const [key, entry] of memory) if (entry.expiresAt <= now) memory.delete(key);
}

export const ephemeralStore = {
    /**
     * Stores `value` under `key` for `ttlSeconds` only when the key is absent. Returns `true` when
     * this call wrote it (the first caller of the window), `false` when it already existed.
     */
    async setOnce(key: string, ttlSeconds: number, value = "1"): Promise<boolean> {
        if (redisBacked()) {
            const answer = await (await redis()).set(key, value, "EX", ttlSeconds, "NX");
            return answer === "OK";
        }
        const now = Date.now();
        sweep(now);
        if (liveEntry(key, now)) return false;
        memory.set(key, { value, expiresAt: now + ttlSeconds * 1000 });
        return true;
    },

    /** Stores `value` under `key` for `ttlSeconds`, replacing any previous value. */
    async put(key: string, value: string, ttlSeconds: number): Promise<void> {
        if (redisBacked()) {
            await (await redis()).set(key, value, "EX", ttlSeconds);
            return;
        }
        sweep();
        memory.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    },

    /** Reads and deletes `key` in one step (single use), or `null` when absent or expired. */
    async take(key: string): Promise<string | null> {
        if (redisBacked()) {
            return (await redis()).getdel(key);
        }
        const entry = liveEntry(key);
        memory.delete(key);
        return entry?.value ?? null;
    },

    /** Reads `key` without consuming it (presence heartbeats), or `null` when absent or expired. */
    async peek(key: string): Promise<string | null> {
        if (redisBacked()) {
            return (await redis()).get(key);
        }
        return liveEntry(key)?.value ?? null;
    },

    /** Deletes `key`. */
    async forget(key: string): Promise<void> {
        if (redisBacked()) {
            await (await redis()).del(key);
            return;
        }
        memory.delete(key);
    },

    /** Empties the in-process map (tests). */
    resetMemory(): void {
        memory.clear();
    },
};
