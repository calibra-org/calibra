/**
 * Process-local TTL memo with in-flight de-duplication, used to share one Docker / Postgres /
 * Redis round trip between every console tab polling the same endpoint. Deliberately NOT the
 * Bentocache store: these snapshots are seconds-fresh diagnostics of THIS box, never invalidated
 * by a write, and must not add Redis traffic while Redis itself is what's being diagnosed.
 */

interface Entry {
    at: number;
    value: unknown;
}

const entries = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

/**
 * Return the cached value for `key` when younger than `ttlMs`, else run `factory` once — concurrent
 * callers during a refresh await the same promise. A failed factory is not cached.
 *
 * `staleMs` (stale-while-revalidate): a value older than `ttlMs` but younger than `staleMs` is
 * returned at once while one background refresh runs. Used for the Docker stats, whose
 * `stream=false` call takes ~1–2s by design, so no viewer ever waits on it after the first load.
 */
export async function memo<T>(key: string, ttlMs: number, factory: () => Promise<T>, staleMs = 0): Promise<T> {
    const hit = entries.get(key);
    const age = hit ? Date.now() - hit.at : Number.POSITIVE_INFINITY;
    if (hit && age < ttlMs) return hit.value as T;
    const pending = inflight.get(key);
    if (hit && age < staleMs) {
        if (!pending) void refresh(key, factory).catch(() => undefined);
        return hit.value as T;
    }
    if (pending) return pending as Promise<T>;
    return refresh(key, factory);
}

function refresh<T>(key: string, factory: () => Promise<T>): Promise<T> {
    const run = factory()
        .then((value) => {
            entries.set(key, { at: Date.now(), value });
            return value;
        })
        .finally(() => inflight.delete(key));
    inflight.set(key, run);
    return run;
}

/** Drop every memoised value (tests, and after the sampler refreshes slow-cadence data). */
export function clearMemo(prefix?: string): void {
    if (prefix === undefined) {
        entries.clear();
        return;
    }
    for (const key of entries.keys()) {
        if (key.startsWith(prefix)) entries.delete(key);
    }
}

/** Raised by {@link withTimeout}; probes map it to the `timeout` unavailable reason. */
export class ProbeTimeout extends Error {
    constructor(label: string, ms: number) {
        super(`${label} timed out after ${ms}ms`);
        this.name = "ProbeTimeout";
    }
}

/** Reject with {@link ProbeTimeout} when `promise` hasn't settled within `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ProbeTimeout(label, ms)), ms);
        timer.unref?.();
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
