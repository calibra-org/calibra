/**
 * Per-layer view memory: the scroll offset and small UI state (the open tab) of one sheet for one
 * record, kept for the browser tab's session. A layer that comes back (Back from another page, a
 * reload of a deep link, Forward after closing) reads it and lands where the operator left it.
 *
 * Keyed by `<sheetId>~<entity>`, so the same record reopened later restores its state while a
 * different record starts fresh. Mirrored to `sessionStorage` (one JSON blob, best effort: a full or
 * blocked storage just loses the memory); the in-memory map stays authoritative for this page load.
 */

const STORAGE_KEY = "raayti.sheets.memory";
/** Oldest scopes are dropped past this many, so the blob never grows without bound. */
const MAX_SCOPES = 60;

type Scope = Record<string, unknown>;

let cache: Map<string, Scope> | null = null;

function load(): Map<string, Scope> {
    if (cache !== null) return cache;
    cache = new Map();
    try {
        const raw = typeof window === "undefined" ? null : window.sessionStorage.getItem(STORAGE_KEY);
        if (raw !== null) {
            const parsed = JSON.parse(raw) as unknown;
            if (Array.isArray(parsed)) {
                for (const entry of parsed) {
                    if (
                        Array.isArray(entry) &&
                        typeof entry[0] === "string" &&
                        typeof entry[1] === "object" &&
                        entry[1] !== null
                    ) {
                        cache.set(entry[0], entry[1] as Scope);
                    }
                }
            }
        }
    } catch {
        /** Storage unavailable or corrupt: start empty. */
    }
    return cache;
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleFlush(): void {
    if (typeof window === "undefined" || flushTimer !== null) return;
    flushTimer = setTimeout(() => {
        flushTimer = null;
        try {
            window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...load()]));
        } catch {
            /** Quota or privacy mode: the in-memory copy still serves this page load. */
        }
    }, 150);
}

/** The remembered value for `key` in a layer's scope, or `undefined`. */
export function readSheetMemory(scope: string, key: string): unknown {
    return load().get(scope)?.[key];
}

/** Remember `value` for `key` in a layer's scope (the scope moves to the most-recent end). */
export function writeSheetMemory(scope: string, key: string, value: unknown): void {
    const map = load();
    const current = map.get(scope) ?? {};
    map.delete(scope);
    map.set(scope, { ...current, [key]: value });
    while (map.size > MAX_SCOPES) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
    }
    scheduleFlush();
}

/** Test seam: forget everything (memory and storage). */
export function resetSheetMemory(): void {
    cache = new Map();
    try {
        if (typeof window !== "undefined") window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
        /** Nothing to clear. */
    }
}
