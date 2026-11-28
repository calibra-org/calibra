"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Per-viewer optional-column visibility for a console table, persisted in `localStorage` (every
 * access wrapped in try/catch — private windows and blocked storage just fall back to the
 * defaults). Built on `useSyncExternalStore` so the server render and the first client render agree
 * on the defaults (no hydration mismatch) and every table instance on the page stays in sync.
 */
const listeners = new Set<() => void>();

function read(key: string): string | null {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", listener);
    };
}

/** Parse a stored JSON column map, keeping only known keys with boolean values. */
export function parseColumnPrefs<K extends string>(raw: string | null, defaults: Record<K, boolean>): Record<K, boolean> {
    if (!raw) return defaults;
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const out = { ...defaults };
        for (const key of Object.keys(defaults) as K[]) {
            if (typeof parsed[key] === "boolean") out[key] = parsed[key] as boolean;
        }
        return out;
    } catch {
        return defaults;
    }
}

export function useColumnPrefs<K extends string>(storageKey: string, defaults: Record<K, boolean>) {
    const raw = useSyncExternalStore(
        subscribe,
        () => read(storageKey),
        () => null,
    );
    const columns = parseColumnPrefs(raw, defaults);
    const setColumn = useCallback(
        (key: K, visible: boolean) => {
            const next = { ...parseColumnPrefs(read(storageKey), defaults), [key]: visible };
            try {
                window.localStorage.setItem(storageKey, JSON.stringify(next));
            } catch {
                /** Storage unavailable — the toggle simply won't persist. */
            }
            for (const listener of listeners) listener();
        },
        [storageKey, defaults],
    );
    return [columns, setColumn] as const;
}
