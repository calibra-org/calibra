"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet } from "#/lib/queries/api-client";

/**
 * The blog's taxonomy (blog spec §5.7): post categories (one tree of at most 200, read whole) and
 * post tags (a TableView list with the folded search `q`). This file holds the reads the posts list
 * needs (its facets and the bulk «افزودن دسته» / «افزودن برچسب» pickers); the category and tag
 * screens add their writes here.
 */

type Schemas = AdminSchemas["schemas"];

export type AdminPostCategory = Schemas["AdminPostCategory"];
export type AdminPostTag = Schemas["AdminPostTag"];

/** Every taxonomy query key starts here, so one invalidation refreshes categories and tags. */
const ROOT = ["admin", "post-taxonomy"] as const;

/** The most tags one request may return (the TableView `limit` maximum). */
export const POST_TAGS_PAGE_MAX = 100;

/** Every post category, in tree order (a parent before its children, siblings by position), with its depth. */
export function usePostCategories(enabled = true) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "categories", { locale }],
        queryFn: ({ signal }) => apiGet<{ data: AdminPostCategory[] }>("post-categories", { locale, signal }),
        select: (payload) => payload.data,
        staleTime: 60_000,
        enabled,
    });
}

/** Post tags by name, matching `q` when given (the first {@link POST_TAGS_PAGE_MAX}). */
export function usePostTags(q = "", enabled = true) {
    const locale = useLocale() as Locale;
    const search = q.trim();
    return useQuery({
        queryKey: [...ROOT, "tags", { locale, q: search }],
        queryFn: ({ signal }) =>
            apiGet<{ data: AdminPostTag[] }>("post-tags", {
                locale,
                signal,
                query: { q: search || undefined, limit: POST_TAGS_PAGE_MAX, page: 1 },
            }),
        select: (payload) => payload.data,
        staleTime: 60_000,
        enabled,
    });
}

/** One-shot tag search for a combobox (same cache entries as {@link usePostTags}). */
export function fetchPostTags(locale: Locale, q: string): Promise<AdminPostTag[]> {
    const search = q.trim();
    return apiGet<{ data: AdminPostTag[] }>("post-tags", {
        locale,
        query: { q: search || undefined, limit: POST_TAGS_PAGE_MAX, page: 1 },
    }).then((payload) => payload.data);
}
