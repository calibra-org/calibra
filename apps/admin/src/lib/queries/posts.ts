"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { patchListForBulk, tabOfListKey } from "#/lib/posts/bulk";
import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";
import { type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";
import type { Paginated } from "#/lib/types";

/**
 * Admin Posts «نوشته‌ها» (blog spec §5.7): the shop's blog. This file holds the list side (the
 * table, the tab counts, the pinned order, bulk actions, duplicate / trash / restore / delete and
 * pin flips); the editor's draft, publish and version hooks join it with the editor screen. Every
 * call goes through the same-origin proxy (`/api/admin/posts/...`) and is typed by the SDK admin
 * schemas.
 */

type Schemas = AdminSchemas["schemas"];

export type AdminPostSummary = Schemas["AdminPostSummary"];
export type AdminPost = Schemas["AdminPost"];
export type AdminPostCounts = Schemas["AdminPostCounts"];
export type AdminPostReference = Schemas["AdminPostReference"];
export type PostDisplayStatus = Schemas["AdminPostDisplayStatus"];
export type AdminPostBulk = Schemas["AdminPostBulk"];
export type AdminPostBulkResult = Schemas["AdminPostBulkResult"];
export type AdminPostBulkItem = Schemas["AdminPostBulkItem"];

/** The list's status tabs, in strip order (`all` leaves the trash out; `pinned` is any pinned post). */
export const POST_TABS = ["all", "published", "scheduled", "draft", "hidden", "pinned", "trash"] as const;
export type PostTab = (typeof POST_TABS)[number];

/** The most posts that can be pinned at once (the API's `MAX_PINNED_POSTS`): the pinned tab shows them all. */
export const MAX_PINNED_POSTS = 50;

/**
 * Top-level extras `GET /admin/posts` accepts besides the TableView grammar. Keys are the wire keys
 * the controller validates; anything else would 422.
 */
export interface PostsListParams {
    query?: TableViewQuery;
    q?: string;
    status?: PostTab;
    categoryId?: number;
    tagId?: number;
    /** The author's membership id. */
    authorId?: number;
}

const PER_PAGE_DEFAULT = 25;

/** Every posts query key starts here, so one invalidation refreshes the list, counts and details. */
const ROOT = ["admin", "posts"] as const;

interface ListEnvelope {
    data: AdminPostSummary[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

/** A positive safe integer, or `undefined` (a filter that names nothing is no filter). */
function idParam(value: number | undefined): number | undefined {
    return value !== undefined && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function usePostsList(params: PostsListParams = {}) {
    const locale = useLocale() as Locale;
    const query: TableViewQuery = params.query ?? { page: 1, limit: PER_PAGE_DEFAULT, filter: [], filterOr: [], sort: [] };
    const sdkQuery = tableViewQueryToSdkQuery(query, {
        q: params.q?.trim() || undefined,
        status: params.status !== undefined && params.status !== "all" ? params.status : undefined,
        category_id: idParam(params.categoryId),
        tag_id: idParam(params.tagId),
        author_id: idParam(params.authorId),
    });
    return useListQuery<ListEnvelope, Error, Paginated<AdminPostSummary>>({
        queryKey: [...ROOT, "list", { locale, sdkQuery }],
        queryFn: ({ signal }) => apiGet<ListEnvelope>("posts", { locale, query: sdkQuery, signal }),
        select: (payload) => ({
            data: payload.data ?? [],
            meta: payload.meta ?? { page: query.page, limit: query.limit, total: payload.data?.length ?? 0, lastPage: 1 },
        }),
    });
}

/** The pinned tab: every pinned post (at most {@link MAX_PINNED_POSTS}) in the pin order. */
export function usePinnedPosts(enabled = true) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "pinned", { locale }],
        queryFn: ({ signal }) =>
            apiGet<ListEnvelope>("posts", { locale, signal, query: { status: "pinned", limit: MAX_PINNED_POSTS, page: 1 } }),
        select: (payload) => payload.data ?? [],
        enabled,
    });
}

export function usePostCounts() {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "counts", { locale }],
        queryFn: ({ signal }) => apiGet<{ data: AdminPostCounts }>("posts/counts", { locale, signal }),
        select: (payload) => payload.data,
        staleTime: 30_000,
    });
}

/** Whether `id` can name a post (a positive safe integer); the detail queries stay off otherwise. */
export function isPostId(id: number | null | undefined): id is number {
    return typeof id === "number" && Number.isSafeInteger(id) && id > 0;
}

/** Where the post is linked from (the shop design, pages, other posts); refetched whenever it is shown. */
export function usePostReferences(id: number | null, enabled = true) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "references", { locale, id }],
        queryFn: ({ signal }) => apiGet<{ data: AdminPostReference[] }>(`posts/${id}/references`, { locale, signal }),
        select: (payload) => payload.data,
        enabled: enabled && isPostId(id),
        staleTime: 0,
    });
}

function invalidatePosts(qc: QueryClient) {
    return qc.invalidateQueries({ queryKey: ROOT });
}

/** Copies a post as a hidden draft «… (کپی)» with its body, meta and taxonomy. */
export function useDuplicatePost() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPost, Error, number>({
        mutationFn: async (id) => (await apiMutate<{ data: AdminPost }>("POST", `posts/${id}/duplicate`, { shop, locale })).data,
        onSuccess: () => void invalidatePosts(qc),
    });
}

/** Moves a post to the trash (204): it leaves the store, loses its schedule and pin, and keeps its slugs. */
export function useTrashPost() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<void, Error, number>({
        mutationFn: (id) => apiMutate<void>("DELETE", `posts/${id}`, { shop, locale }),
        onSuccess: () => void invalidatePosts(qc),
    });
}

export function useRestorePost() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPost, Error, number>({
        mutationFn: async (id) => (await apiMutate<{ data: AdminPost }>("POST", `posts/${id}/restore`, { shop, locale })).data,
        onSuccess: () => void invalidatePosts(qc),
    });
}

/** Deletes a trashed, unreferenced post for good; 409 `E_POST_REFERENCED` carries the references. */
export function useDeletePost() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<void, Error, number>({
        mutationFn: (id) => apiMutate<void>("DELETE", `posts/${id}/permanent`, { shop, locale }),
        onSuccess: () => void invalidatePosts(qc),
    });
}

/**
 * Pins or unpins one post (`PATCH posts/:id { pinned }`, `posts.publish` only). A new pin goes last
 * in the pin order; the API refuses past {@link MAX_PINNED_POSTS}.
 */
export function usePinPost() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPost, Error, { id: number; pinned: boolean }>({
        mutationFn: async ({ id, pinned }) =>
            (await apiMutate<{ data: AdminPost }>("PATCH", `posts/${id}`, { shop, locale, body: { pinned } })).data,
        onSuccess: () => void invalidatePosts(qc),
    });
}

/**
 * The pin order (`POST posts/pins/reorder { ids }`, every pinned post once, `posts.publish` only).
 * The pinned rows reorder in the cache at once and roll back if the request fails; the answer is
 * the pinned posts in their new order.
 */
export function useReorderPins() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    const key = [...ROOT, "pinned", { locale }];
    return useMutation<AdminPostSummary[], Error, number[], { previous: ListEnvelope | undefined }>({
        mutationFn: async (ids) =>
            (await apiMutate<{ data: AdminPostSummary[] }>("POST", "posts/pins/reorder", { shop, locale, body: { ids } })).data,
        onMutate: async (ids) => {
            await qc.cancelQueries({ queryKey: key });
            const previous = qc.getQueryData<ListEnvelope>(key);
            if (previous) {
                const rank = new Map(ids.map((id, index) => [id, index]));
                const last = ids.length;
                qc.setQueryData<ListEnvelope>(key, {
                    ...previous,
                    data: [...previous.data].sort((a, b) => (rank.get(a.id) ?? last) - (rank.get(b.id) ?? last)),
                });
            }
            return { previous };
        },
        onError: (_error, _ids, context) => {
            if (context?.previous) qc.setQueryData(key, context.previous);
        },
        onSuccess: (rows) => {
            const previous = qc.getQueryData<ListEnvelope>(key);
            qc.setQueryData<ListEnvelope>(key, { ...previous, data: rows });
        },
        onSettled: () => void qc.invalidateQueries({ queryKey: ROOT, predicate: (query) => query.queryKey[2] !== "pinned" }),
    });
}

/**
 * One action on many posts (`POST posts/bulk`). Optimistic: every cached list page is patched at
 * once (rows change in place or leave their tab, `meta.total` follows) and rolled back if the
 * request fails. The answer is per post, so once it lands the lists, counts and pins refetch: a
 * post the API skipped snaps back to the server's truth.
 */
export function useBulkPosts() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<
        AdminPostBulkResult,
        Error,
        AdminPostBulk,
        { snapshot: Array<[readonly unknown[], ListEnvelope | undefined]> }
    >({
        mutationFn: async (body) =>
            (await apiMutate<{ data: AdminPostBulkResult }>("POST", "posts/bulk", { shop, locale, body })).data,
        onMutate: async ({ action, ids }) => {
            const listKey = [...ROOT, "list"];
            await qc.cancelQueries({ queryKey: listKey });
            const snapshot = qc.getQueriesData<ListEnvelope>({ queryKey: listKey });
            const selected = new Set(ids);
            for (const [key, value] of snapshot) {
                if (value === undefined) continue;
                qc.setQueryData<ListEnvelope>(key, patchListForBulk(value, tabOfListKey(key), action, selected));
            }
            return { snapshot };
        },
        onError: (_error, _body, context) => {
            for (const [key, value] of context?.snapshot ?? []) qc.setQueryData(key, value);
        },
        onSettled: () => invalidatePosts(qc),
    });
}
