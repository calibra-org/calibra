"use client";

import { useCallback, useSyncExternalStore } from "react";

import { parseRecentSearches, pushRecentSearch, RECENT_SEARCHES_KEY } from "./recent-searches";

/** Fired on this tab when the list changes (the `storage` event only reaches OTHER tabs). */
const CHANGE_EVENT = "calibra:recent-searches";
const EMPTY: string[] = [];

function readRaw(): string | null {
    try {
        return window.localStorage.getItem(RECENT_SEARCHES_KEY);
    } catch {
        return null;
    }
}

/** The parsed list, cached by its raw string so the store snapshot is stable between changes. */
let cached: { raw: string | null; list: string[] } = { raw: null, list: EMPTY };
function snapshot(): string[] {
    const raw = readRaw();
    if (raw !== cached.raw) cached = { raw, list: raw === null ? EMPTY : parseRecentSearches(raw) };
    return cached.list;
}

function subscribe(onChange: () => void): () => void {
    window.addEventListener("storage", onChange);
    window.addEventListener(CHANGE_EVENT, onChange);
    return () => {
        window.removeEventListener("storage", onChange);
        window.removeEventListener(CHANGE_EVENT, onChange);
    };
}

function write(list: string[]): void {
    try {
        if (list.length === 0) window.localStorage.removeItem(RECENT_SEARCHES_KEY);
        else window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(list));
    } catch {
        /** Private mode / blocked storage: recents are a convenience, the search still works. */
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * The shopper's recent searches (this browser only, never sent anywhere), as an external store over
 * `localStorage`: empty on the server and during hydration, so server and client markup match, and
 * shared live by every search box on the page (and other tabs). Every storage access is guarded.
 */
export function useRecentSearches(): {
    items: string[];
    add: (query: string) => void;
    remove: (query: string) => void;
    clear: () => void;
} {
    const items = useSyncExternalStore(subscribe, snapshot, () => EMPTY);
    const add = useCallback((query: string) => write(pushRecentSearch(snapshot(), query)), []);
    const remove = useCallback((query: string) => write(snapshot().filter((item) => item !== query)), []);
    const clear = useCallback(() => write([]), []);
    return { items, add, remove, clear };
}
