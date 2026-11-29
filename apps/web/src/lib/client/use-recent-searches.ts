"use client";

import { useCallback, useEffect, useState } from "react";

import { parseRecentSearches, pushRecentSearch, RECENT_SEARCHES_KEY } from "./recent-searches";

function read(): string[] {
    try {
        return parseRecentSearches(window.localStorage.getItem(RECENT_SEARCHES_KEY));
    } catch {
        return [];
    }
}

function write(list: string[]): void {
    try {
        if (list.length === 0) window.localStorage.removeItem(RECENT_SEARCHES_KEY);
        else window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(list));
    } catch {
        /** Private mode / blocked storage: recents are a convenience, the search still works. */
    }
}

/**
 * The shopper's recent searches (this browser only, never sent anywhere). Empty during SSR and
 * until mounted, so server and client markup match; every storage access is guarded.
 */
export function useRecentSearches(): {
    items: string[];
    add: (query: string) => void;
    remove: (query: string) => void;
    clear: () => void;
} {
    const [items, setItems] = useState<string[]>([]);
    useEffect(() => {
        setItems(read());
    }, []);
    const add = useCallback((query: string) => {
        const next = pushRecentSearch(read(), query);
        write(next);
        setItems(next);
    }, []);
    const remove = useCallback((query: string) => {
        const next = read().filter((item) => item !== query);
        write(next);
        setItems(next);
    }, []);
    const clear = useCallback(() => {
        write([]);
        setItems([]);
    }, []);
    return { items, add, remove, clear };
}
