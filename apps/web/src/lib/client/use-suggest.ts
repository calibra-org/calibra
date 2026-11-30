"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { keys } from "./keys";
import { useDebouncedValue } from "./use-debounced-value";

/** One search-as-you-type hit, as `GET /api/suggest` trims it. */
export interface Suggestion {
    id: number;
    name: string;
    slug: string;
    image: string | null;
    price: number | null;
}

/** The shortest query worth asking about. */
export const SUGGEST_MIN_LENGTH = 2;
/** Typing pause before a request goes out. */
export const SUGGEST_DEBOUNCE_MS = 200;

/**
 * Product suggestions for a search box: debounced, cached per (locale, query), and the previous
 * hits stay on screen while the next ones load, so the list never flashes empty mid-word. Disabled
 * below {@link SUGGEST_MIN_LENGTH} characters.
 */
export function useSuggest(query: string): { data: Suggestion[]; isFetching: boolean; enabled: boolean } {
    const locale = useLocale();
    const q = useDebouncedValue(query.trim(), SUGGEST_DEBOUNCE_MS);
    const enabled = q.length >= SUGGEST_MIN_LENGTH;
    const { data, isFetching } = useQuery<Suggestion[]>({
        queryKey: keys.suggest(q, locale),
        queryFn: async ({ signal }) => {
            const res = await fetch(`/api/suggest?q=${encodeURIComponent(q)}&locale=${locale}`, { signal });
            if (!res.ok) return [];
            const body = (await res.json()) as { data: Suggestion[] };
            return body.data;
        },
        enabled,
        placeholderData: keepPreviousData,
        staleTime: 60_000,
    });
    return { data: enabled ? (data ?? []) : [], isFetching, enabled };
}
