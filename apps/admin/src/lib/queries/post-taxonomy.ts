"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCallback, useMemo } from "react";

import type { TaxonomyId, TaxonomyNode, TaxonomySource } from "#/components/business/taxonomy-field";
import { displayLocalized, useEditingLocale } from "#/components/localized";
import { apiGet, apiMutate, proxyErrorStatus } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";
import { type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";
import { serializeTableViewQuery } from "#/lib/table-view/serialize";
import type { Paginated } from "#/lib/types";

/**
 * The blog's taxonomy (blog spec §5.7): post categories (one tree of at most 200, read whole) and
 * post tags (a TableView list with the folded search `q`). This file holds the reads the posts list
 * needs (its facets and the bulk «افزودن دسته» / «افزودن برچسب» pickers), the writes of the
 * categories tree and the tags list, and the editor's `TaxonomyField` sources. Every write passes
 * the shop it was made in and refreshes the taxonomy and the posts (their category names and counts).
 */

type Schemas = AdminSchemas["schemas"];

export type AdminPostCategory = Schemas["AdminPostCategory"];
export type AdminPostTag = Schemas["AdminPostTag"];
export type AdminPostCategoryCreate = Schemas["AdminPostCategoryWrite"];
export type AdminPostCategoryUpdate = Schemas["AdminPostCategoryUpdate"];
export type AdminPostTagUpdate = Schemas["AdminPostTagUpdate"];
export type AdminPostCategoriesMeta = Schemas["AdminPostCategoriesMeta"];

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

/**
 * Tags by id (`filter[]=id:in:…`), for chosen tags the first page of {@link usePostTags} does not
 * hold (a shop with more than {@link POST_TAGS_PAGE_MAX} tags). Off without ids.
 */
export function usePostTagsByIds(ids: readonly number[]) {
    const locale = useLocale() as Locale;
    const wanted = [...new Set(ids)].sort((a, b) => a - b);
    return useQuery({
        queryKey: [...ROOT, "tags-by-ids", { locale, ids: wanted.join(",") }],
        queryFn: ({ signal }) =>
            apiGet<{ data: AdminPostTag[] }>("post-tags", {
                locale,
                signal,
                query: {
                    limit: POST_TAGS_PAGE_MAX,
                    page: 1,
                    "filter[]": serializeTableViewQuery({
                        page: 1,
                        limit: POST_TAGS_PAGE_MAX,
                        filter: [{ field: "id", op: "in", value: wanted }],
                        filterOr: [],
                        sort: [],
                    })
                        .filter(([key]) => key === "filter[]")
                        .map(([, value]) => value),
                },
            }),
        select: (payload) => payload.data,
        staleTime: 60_000,
        enabled: wanted.length > 0,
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

/** The tree's whole answer (`GET post-categories`, and every reorder): the categories and their caps. */
export interface PostCategoriesEnvelope {
    data: AdminPostCategory[];
    meta: AdminPostCategoriesMeta;
}

/** The categories with the tree's caps (200 categories, 3 levels), for the categories screen. */
export function usePostCategoriesTree() {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "categories", { locale }],
        queryFn: ({ signal }) => apiGet<PostCategoriesEnvelope>("post-categories", { locale, signal }),
        staleTime: 60_000,
    });
}

/** A taxonomy write changes the taxonomy and the posts that show it (category names, counts, facets). */
function invalidateTaxonomy(qc: QueryClient) {
    void qc.invalidateQueries({ queryKey: ROOT });
    void qc.invalidateQueries({ queryKey: ["admin", "posts"] });
}

export function useCreatePostCategory() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostCategory, Error, AdminPostCategoryCreate>({
        mutationFn: async (body) =>
            (await apiMutate<{ data: AdminPostCategory }>("POST", "post-categories", { shop, locale, body })).data,
        onSuccess: () => invalidateTaxonomy(qc),
    });
}

export function useUpdatePostCategory() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostCategory, Error, { id: number; body: AdminPostCategoryUpdate }>({
        mutationFn: async ({ id, body }) =>
            (await apiMutate<{ data: AdminPostCategory }>("PATCH", `post-categories/${id}`, { shop, locale, body })).data,
        onSuccess: () => invalidateTaxonomy(qc),
    });
}

/** Deletes a category: its children move up a level and its posts lose it (409 `E_POST_CATEGORY_REFERENCED` while a link names it). */
export function useDeletePostCategory() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<void, Error, number>({
        mutationFn: async (id) => {
            await apiMutate<void>("DELETE", `post-categories/${id}`, { shop, locale });
        },
        onSuccess: () => invalidateTaxonomy(qc),
    });
}

/**
 * One drop in the tree (`POST post-categories/reorder`, the product tree's shape: the moved
 * category's parent and that parent's full child list). Rejects on failure so the tree rolls back;
 * the answer is the whole tree, which replaces the cached one.
 */
export function useReorderPostCategories() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<PostCategoriesEnvelope, Error, { parent_id: number | null; ids: number[] }>({
        mutationFn: (body) => apiMutate<PostCategoriesEnvelope>("POST", "post-categories/reorder", { shop, locale, body }),
        onSuccess: (envelope) => qc.setQueryData([...ROOT, "categories", { locale }], envelope),
        onSettled: () => void qc.invalidateQueries({ queryKey: ["admin", "posts"] }),
    });
}

/** The tags screen's page: the TableView grammar plus the folded search `q`. */
export function usePostTagsList(query: TableViewQuery, q: string) {
    const locale = useLocale() as Locale;
    const sdkQuery = tableViewQueryToSdkQuery(query, { q: q.trim() || undefined });
    return useListQuery<{ data: AdminPostTag[]; meta?: Paginated<AdminPostTag>["meta"] }, Error, Paginated<AdminPostTag>>({
        queryKey: [...ROOT, "tags-list", { locale, sdkQuery }],
        queryFn: ({ signal }) => apiGet("post-tags", { locale, signal, query: sdkQuery }),
        select: (payload) => ({
            data: payload.data ?? [],
            meta: payload.meta ?? { page: query.page, limit: query.limit, total: payload.data?.length ?? 0, lastPage: 1 },
        }),
    });
}

/** One tag by id (`filter[]=id:eq:<id>`; there is no single-tag read), for its sheet. `null` when it is gone. */
export function usePostTag(id: number | null) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "tag", { locale, id }],
        queryFn: async ({ signal }) => {
            const payload = await apiGet<{ data: AdminPostTag[] }>("post-tags", {
                locale,
                signal,
                query: { "filter[]": `id:eq:${id}`, limit: 1, page: 1 },
            });
            return payload.data[0] ?? null;
        },
        enabled: id !== null,
    });
}

/** Creates a tag, or answers the existing one whose folded name matches (`created` is then `false`). */
export function useCreatePostTag() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostTag, Error, { name: string; slug?: string | null }>({
        mutationFn: async ({ name, slug }) =>
            (
                await apiMutate<{ data: AdminPostTag }>("POST", "post-tags", {
                    shop,
                    locale,
                    body: { name: { fa: name }, slug: slug ?? null },
                })
            ).data,
        onSuccess: () => invalidateTaxonomy(qc),
    });
}

/** Renames a tag; a name another tag already has is 422 `E_POST_TAG_NAME_TAKEN` with that tag's id (`meta.tag_id`). */
export function useUpdatePostTag() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostTag, Error, { id: number; body: AdminPostTagUpdate }>({
        mutationFn: async ({ id, body }) =>
            (await apiMutate<{ data: AdminPostTag }>("PATCH", `post-tags/${id}`, { shop, locale, body })).data,
        onSuccess: () => invalidateTaxonomy(qc),
    });
}

/** Deletes tags one by one (a 404 counts as already gone); the posts lose them. */
export function useDeletePostTags() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<void, Error, readonly number[]>({
        mutationFn: async (ids) => {
            for (const id of ids) {
                try {
                    await apiMutate<void>("DELETE", `post-tags/${id}`, { shop, locale });
                } catch (error) {
                    if (proxyErrorStatus(error) !== 404) throw error;
                }
            }
        },
        onSettled: () => invalidateTaxonomy(qc),
    });
}

/** «ادغام با…»: the tag's posts move to `intoId` and the tag goes; answers the target. */
export function useMergePostTag() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostTag, Error, { id: number; intoId: number }>({
        mutationFn: async ({ id, intoId }) =>
            (
                await apiMutate<{ data: AdminPostTag }>("POST", `post-tags/${id}/merge`, {
                    shop,
                    locale,
                    body: { into_id: intoId },
                })
            ).data,
        onSuccess: () => invalidateTaxonomy(qc),
    });
}

/**
 * The editor's categories as a `TaxonomySource`: the tree in the main language with post counts
 * and inline create at the root. Chips open no sheet (the category screen edits them).
 */
export function usePostCategorySource(): TaxonomySource {
    const query = usePostCategories();
    const { mainLocale } = useEditingLocale();
    const create = useCreatePostCategory();
    const nodes = useMemo<TaxonomyNode[]>(
        () =>
            (query.data ?? []).map((row) => ({
                id: row.id,
                name: displayLocalized(row.name, mainLocale, mainLocale),
                parentId: row.parent_id,
                count: row.post_count,
            })),
        [query.data, mainLocale],
    );
    const run = create.mutateAsync;
    const createNode = useCallback(
        async (name: string): Promise<TaxonomyNode> => {
            const row = await run({ name: { fa: name } });
            return { id: row.id as TaxonomyId, name, parentId: null, count: 0 };
        },
        [run],
    );
    return useMemo(
        () => ({ kind: "post_category", nodes, isPending: query.isPending, isError: query.isError, create: createNode }),
        [nodes, query.isPending, query.isError, createNode],
    );
}

/**
 * The editor's tags as a `TaxonomySource`: the shop's tags (the first {@link POST_TAGS_PAGE_MAX}
 * by name) plus the post's own `selected` tags fetched by id when that page does not hold them, so
 * a chosen tag always shows its name; free entry, where a typed name that folds to an existing tag
 * answers that tag.
 */
export function usePostTagSource(selected: readonly number[] = []): TaxonomySource {
    const query = usePostTags();
    const loaded = query.data;
    const missing = useMemo(
        () => (loaded === undefined ? [] : selected.filter((id) => !loaded.some((row) => row.id === id))),
        [loaded, selected],
    );
    const extra = usePostTagsByIds(missing);
    const { mainLocale } = useEditingLocale();
    const create = useCreatePostTag();
    const nodes = useMemo<TaxonomyNode[]>(() => {
        const rows = [...(loaded ?? [])];
        for (const row of extra.data ?? []) if (!rows.some((known) => known.id === row.id)) rows.push(row);
        return rows.map((row) => ({
            id: row.id,
            name: displayLocalized(row.name, mainLocale, mainLocale),
            count: row.post_count,
        }));
    }, [loaded, extra.data, mainLocale]);
    const run = create.mutateAsync;
    const createNode = useCallback(
        async (name: string): Promise<TaxonomyNode> => {
            const row = await run({ name });
            return { id: row.id as TaxonomyId, name: displayLocalized(row.name, mainLocale, mainLocale), count: row.post_count };
        },
        [run, mainLocale],
    );
    return useMemo(
        () => ({ kind: "post_tag", nodes, isPending: query.isPending, isError: query.isError, create: createNode }),
        [nodes, query.isPending, query.isError, createNode],
    );
}
