"use client";

import { useEffect, useRef, useState } from "react";

import type { ComboboxOption } from "./combobox.types";

interface UseOptionSearchArgs {
    /** Whether the search should run at all (popup open, or a preloading picker). */
    enabled: boolean;
    query: string;
    /** Async loader called with the debounced query. */
    onSearch: (query: string) => Promise<ComboboxOption[]>;
    /** Fired with every fresh (non-stale) result list, e.g. to cache labels for chips. */
    onResults?: (options: ComboboxOption[]) => void;
    debounceMs?: number;
}

interface UseOptionSearchResult {
    options: ComboboxOption[];
    /**
     * `true` from the keystroke until the matching response settles — covering the debounce window
     * as well as the request itself. Drive the inline spinner from this, and only render an
     * empty-results state when it is `false`, so "no results" never flashes ahead of the answer.
     */
    isPending: boolean;
}

/**
 * Debounced async option search shared by the admin pickers ({@link Combobox}, `MultiCombobox`,
 * `ResourcePicker`). A request-id guards against stale responses from earlier keystrokes, and the
 * last settled query is tracked so the pending flag also spans the debounce window.
 */
export function useOptionSearch({
    enabled,
    query,
    onSearch,
    onResults,
    debounceMs = 250,
}: UseOptionSearchArgs): UseOptionSearchResult {
    const [options, setOptions] = useState<ComboboxOption[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [settledQuery, setSettledQuery] = useState<string | null>(null);
    const lastRequest = useRef(0);
    const onResultsRef = useRef(onResults);
    useEffect(() => {
        onResultsRef.current = onResults;
    });

    useEffect(() => {
        if (!enabled) return;
        const handle = setTimeout(async () => {
            const requestId = ++lastRequest.current;
            setIsSearching(true);
            try {
                const next = await onSearch(query);
                if (requestId !== lastRequest.current) return;
                setOptions(next);
                onResultsRef.current?.(next);
            } finally {
                if (requestId === lastRequest.current) {
                    setIsSearching(false);
                    setSettledQuery(query);
                }
            }
        }, debounceMs);
        return () => clearTimeout(handle);
    }, [enabled, query, onSearch, debounceMs]);

    return { options, isPending: isSearching || (enabled && settledQuery !== query) };
}
