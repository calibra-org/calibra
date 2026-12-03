"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useQueries } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useMemo } from "react";

import { apiGet } from "#/lib/queries/api-client";

/** One attribute value as the product page needs it: its name, and its swatch colour if it has one. */
export interface TermInfo {
    id: number;
    attributeId: number;
    name: string;
    colorHex: string | null;
}

interface TermsPage {
    data: { id: number; attribute_id?: number; name?: string; slug?: string; color_hex?: string | null }[];
    meta?: { lastPage?: number };
}

/** The API's page cap; an attribute with more values (a 102-colour palette) is read page by page. */
const PAGE_SIZE = 100;
/** A safety stop so a misbehaving `lastPage` can never loop. */
const MAX_PAGES = 20;

/** Every value of one attribute, all pages. */
export async function fetchAllTerms(attributeId: number, locale: Locale, signal?: AbortSignal): Promise<TermInfo[]> {
    const out: TermInfo[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
        const res = await apiGet<TermsPage>(`attributes/${attributeId}/terms`, {
            locale,
            signal,
            query: { page, limit: PAGE_SIZE },
        });
        for (const row of res.data ?? []) {
            out.push({
                id: Number(row.id),
                attributeId,
                name: row.name ?? row.slug ?? `#${row.id}`,
                colorHex: row.color_hex ?? null,
            });
        }
        const last = Number(res.meta?.lastPage ?? 1);
        if (page >= last || (res.data ?? []).length < PAGE_SIZE) break;
    }
    return out;
}

/** The query key for one attribute's full value list (distinct from the first-page `terms` key). */
export function allTermsKey(attributeId: number, locale: string) {
    return ["admin", "attributes", attributeId, "terms", "all", locale] as const;
}

/**
 * Every value of the given attributes, indexed by id: what turns a version's pins into «مشکی /
 * ۱۲۸GB» instead of «نسخهٔ #981». `isLoading` stays true until each attribute's list is in.
 */
export function useTermIndex(attributeIds: readonly number[]): {
    terms: Record<number, TermInfo>;
    byAttribute: Record<number, TermInfo[]>;
    isLoading: boolean;
} {
    const locale = useLocale() as Locale;
    const ids = useMemo(() => [...new Set(attributeIds)].sort((a, b) => a - b), [attributeIds]);
    const results = useQueries({
        queries: ids.map((attributeId) => ({
            queryKey: allTermsKey(attributeId, locale),
            queryFn: ({ signal }: { signal: AbortSignal }) => fetchAllTerms(attributeId, locale, signal),
            staleTime: 60 * 1000,
        })),
    });
    const isLoading = results.some((result) => result.isPending);
    /** Rebuilt each render: a few hundred values at most, and `useQueries` hands back a new array anyway. */
    const terms: Record<number, TermInfo> = {};
    const byAttribute: Record<number, TermInfo[]> = {};
    results.forEach((result, position) => {
        const attributeId = ids[position];
        if (attributeId === undefined) return;
        byAttribute[attributeId] = result.data ?? [];
        for (const term of result.data ?? []) terms[term.id] = term;
    });
    const index = { terms, byAttribute };
    return { ...index, isLoading };
}
