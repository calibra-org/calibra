"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import type { SearchBrand } from "#/lib/search-text";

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

/** What `GET /api/suggest` answers: product hits and the brands whose name matches. */
interface SuggestResponse {
    data: Suggestion[];
    brands: SearchBrand[];
}

const NO_HITS: SuggestResponse = { data: [], brands: [] };

/**
 * Product and brand suggestions for a search box: debounced, cached per (locale, query), and the
 * previous hits stay on screen while the next ones load, so the list never flashes empty mid-word.
 * Disabled below {@link SUGGEST_MIN_LENGTH} characters. Brands are matched on the server, so no
 * page ships the shop's whole brand list for the search.
 */
export function useSuggest(query: string): {
    data: Suggestion[];
    brands: SearchBrand[];
    isFetching: boolean;
    enabled: boolean;
} {
    const locale = useLocale();
    const q = useDebouncedValue(query.trim(), SUGGEST_DEBOUNCE_MS);
    const enabled = q.length >= SUGGEST_MIN_LENGTH;
    const { data, isFetching } = useQuery<SuggestResponse>({
        queryKey: keys.suggest(q, locale),
        queryFn: async ({ signal }) => {
            const res = await fetch(`/api/suggest?q=${encodeURIComponent(q)}&locale=${locale}`, { signal });
            if (!res.ok) return NO_HITS;
            const body = (await res.json()) as Partial<SuggestResponse>;
            return { data: body.data ?? [], brands: body.brands ?? [] };
        },
        enabled,
        placeholderData: keepPreviousData,
        staleTime: 60_000,
    });
    const hits = enabled ? (data ?? NO_HITS) : NO_HITS;
    return { data: hits.data, brands: hits.brands, isFetching, enabled };
}
