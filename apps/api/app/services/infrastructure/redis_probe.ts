/**
 * Redis figures from a single `INFO` round trip (memory, stats, clients, keyspace, server). The
 * command is O(1) on the Redis side and is issued at most once per memo window, so the console
 * adds no measurable load. Only scalar counters are picked — `INFO` carries no secrets, but the
 * raw text is still never forwarded.
 */

export interface RedisSnapshot {
    version: string;
    uptime_seconds: number;
    used_memory_bytes: number;
    peak_memory_bytes: number;
    /** `maxmemory`; null when unlimited (0). */
    max_memory_bytes: number | null;
    eviction_policy: string;
    evicted_keys: number;
    connected_clients: number;
    blocked_clients: number;
    ops_per_sec: number;
    /** keyspace_hits / (hits + misses) since start, null before any lookup. */
    hit_ratio: number | null;
    keyspace: Array<{ db: string; keys: number; expires: number }>;
}

/** Parse `INFO` text into the picked snapshot. */
export function parseRedisInfo(text: string): RedisSnapshot {
    const fields = new Map<string, string>();
    for (const line of text.split(/\r?\n/)) {
        if (!line || line.startsWith("#")) continue;
        const idx = line.indexOf(":");
        if (idx > 0) fields.set(line.slice(0, idx), line.slice(idx + 1));
    }
    const num = (key: string) => {
        const value = Number(fields.get(key));
        return Number.isFinite(value) ? value : 0;
    };
    const keyspace: RedisSnapshot["keyspace"] = [];
    for (const [key, value] of fields) {
        if (!/^db\d+$/.test(key)) continue;
        const parts = Object.fromEntries(value.split(",").map((kv) => kv.split("=") as [string, string]));
        keyspace.push({ db: key, keys: Number(parts.keys ?? 0), expires: Number(parts.expires ?? 0) });
    }
    const hits = num("keyspace_hits");
    const misses = num("keyspace_misses");
    const max = num("maxmemory");
    return {
        version: fields.get("redis_version") ?? "unknown",
        uptime_seconds: num("uptime_in_seconds"),
        used_memory_bytes: num("used_memory"),
        peak_memory_bytes: num("used_memory_peak"),
        max_memory_bytes: max > 0 ? max : null,
        eviction_policy: fields.get("maxmemory_policy") ?? "unknown",
        evicted_keys: num("evicted_keys"),
        connected_clients: num("connected_clients"),
        blocked_clients: num("blocked_clients"),
        ops_per_sec: num("instantaneous_ops_per_sec"),
        hit_ratio: hits + misses > 0 ? hits / (hits + misses) : null,
        keyspace,
    };
}

/** Issue `INFO` on the app's main Redis connection. Callers wrap it in a timeout. */
export async function fetchRedisInfo(): Promise<string> {
    const { default: redis } = await import("@adonisjs/redis/services/main");
    const connection = redis.connection();
    return (await connection.ioConnection.info()) as string;
}
