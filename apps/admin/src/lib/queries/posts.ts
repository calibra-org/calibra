"use client";

import { MAX_PINNED_POSTS } from "@raayti/composer/post";
import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCallback } from "react";

import { patchListForBulk, tabOfListKey } from "#/lib/posts/bulk";
import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useInfiniteListQuery } from "#/lib/queries/infinite-list-query";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";
import { EMPTY_TABLE_VIEW_QUERY, type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";
import type { Paginated } from "#/lib/types";

/**
 * Admin Posts «نوشته‌ها» (blog spec §5.7): the shop's blog. The list side (the table, the tab
 * counts, the pinned order, bulk actions, duplicate / trash / restore / delete and pin flips) and
 * the editor's (the post, slug checks, create, the meta PATCH, the draft autosave, discard,
 * publish / schedule / unschedule and visibility). Every call goes through the same-origin proxy
 * (`/api/admin/posts/...`) and is typed by the SDK admin schemas.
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
export type AdminPostCreate = Schemas["AdminPostCreate"];
export type AdminPostUpdate = Schemas["AdminPostUpdate"];
export type AdminPostSlugCheck = Schemas["AdminPostSlugCheck"];
export type AdminPostDraftWrite = Schemas["AdminPostDraftWrite"];
export type AdminPostDraftResult = Schemas["AdminPostDraftResult"];
export type AdminPostPublish = Schemas["AdminPostPublish"];
export type AdminPostPublishResult = Schemas["AdminPostPublishResult"];
export type AdminPostVersionSummary = Schemas["AdminPostVersionSummary"];
export type AdminPostVersion = Schemas["AdminPostVersion"];
export type AdminPostBlockDiff = Schemas["AdminPostBlockDiff"];
export type AdminPostPreviewToken = Schemas["AdminPostPreviewToken"];
export type AdminPostRelated = Schemas["AdminPostRelated"];

/** The list's status tabs, in strip order (`all` leaves the trash out; `pinned` is any pinned post). */
export const POST_TABS = ["all", "published", "scheduled", "draft", "hidden", "pinned", "trash"] as const;
export type PostTab = (typeof POST_TABS)[number];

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

function invalidatePosts(qc: QueryClient) {
    return qc.invalidateQueries({ queryKey: ROOT });
}

function detailKey(locale: string, id: number) {
    return [...ROOT, "detail", { locale, id }] as const;
}

/** Writes a fresh post into its detail entry (no refetch flash), then refreshes the lists and counts. */
function primeDetail(qc: QueryClient, locale: string, post: AdminPost) {
    qc.setQueryData(detailKey(locale, post.id), { data: post });
    void qc.invalidateQueries({ queryKey: ROOT, predicate: (query) => query.queryKey[2] !== "detail" });
}

/** One post for the editor: the draft body and revision, the meta, the live version's summary. */
export function usePost(id: number | null) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: detailKey(locale, id ?? 0),
        queryFn: ({ signal }) => apiGet<{ data: AdminPost }>(`posts/${id}`, { locale, signal }),
        select: (payload) => payload.data,
        enabled: isPostId(id),
    });
}

/**
 * The places that link to a post (other posts, content pages, the shop design), for the editor's
 * «لینک‌های ورودی». Lazy: `enabled` is the group's open state, so a closed group asks nothing.
 */
export function usePostReferences(id: number, enabled: boolean) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "references", { locale, id }],
        queryFn: ({ signal }) => apiGet<{ data: AdminPostReference[] }>(`posts/${id}/references`, { locale, signal }),
        select: (payload) => payload.data,
        enabled: enabled && isPostId(id),
    });
}

/** How many posts one search of the related-posts picker lists. */
const RELATED_SEARCH_LIMIT = 10;

/**
 * The related-posts picker's search: the shop's posts outside the trash, by folded title or slug
 * (newest first with an empty query). The caller drops the post itself and what is already picked.
 */
export function useRelatedPostSearch(): (query: string) => Promise<AdminPostSummary[]> {
    const locale = useLocale() as Locale;
    return useCallback(
        async (query: string) => {
            const q = query.trim();
            const payload = await apiGet<ListEnvelope>("posts", {
                locale,
                query: { page: 1, limit: RELATED_SEARCH_LIMIT, ...(q === "" ? {} : { q }) },
            });
            return payload.data ?? [];
        },
        [locale],
    );
}

/**
 * The server's verdict on a post slug. `slug` is already normalized and debounced by the caller;
 * `postId` makes the post's own current and old slugs count as free.
 */
export function usePostSlugCheck(slug: string, postId?: number, enabled = true) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "slug-check", { locale, slug, postId: postId ?? null }],
        queryFn: ({ signal }) =>
            apiGet<{ data: AdminPostSlugCheck }>("posts/slug-check", { locale, signal, query: { slug, post_id: postId } }),
        select: (payload) => payload.data,
        enabled: enabled && slug.length > 0,
        staleTime: 5_000,
    });
}

/** Creates a post (the editor's `/posts/new` stub: a placeholder title, an empty body). */
export function useCreatePost() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPost, Error, AdminPostCreate>({
        mutationFn: async (body) => (await apiMutate<{ data: AdminPost }>("POST", "posts", { shop, locale, body })).data,
        onSuccess: (post) => primeDetail(qc, locale, post),
    });
}

/** The inspector's meta save (slug, excerpt, SEO, cover, author, …); never the body or the title. */
export function useUpdatePost(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPost, Error, AdminPostUpdate>({
        mutationFn: async (body) => (await apiMutate<{ data: AdminPost }>("PATCH", `posts/${id}`, { shop, locale, body })).data,
        onSuccess: (post) => primeDetail(qc, locale, post),
    });
}

/**
 * The draft autosave (`PUT posts/:id/draft`). No refetch per save: the detail entry takes the new
 * revision, save time, titles and slug (an unpublished post's slug follows its title) in place, and the lists are only marked stale (they refetch when
 * shown again).
 */
export function useSaveDraft(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostDraftResult, Error, AdminPostDraftWrite>({
        mutationFn: async (body) =>
            (await apiMutate<{ data: AdminPostDraftResult }>("PUT", `posts/${id}/draft`, { shop, locale, body })).data,
        onSuccess: (result) => {
            qc.setQueryData<{ data: AdminPost }>(detailKey(locale, id), (previous) =>
                previous === undefined
                    ? previous
                    : {
                          data: {
                              ...previous.data,
                              revision: result.revision,
                              draft_saved_at: result.saved_at,
                              has_unpublished_changes: result.has_unpublished_changes,
                              title: { ...previous.data.title, ...result.title },
                              slug: result.slug,
                          },
                      },
            );
            void qc.invalidateQueries({
                queryKey: ROOT,
                predicate: (query) => query.queryKey[2] !== "detail",
                refetchType: "none",
            });
        },
    });
}

/** Throws the draft away: the body and titles go back to the live version's. */
export function useDiscardDraft(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPost, Error, number>({
        mutationFn: async (baseRevision) =>
            (
                await apiMutate<{ data: AdminPost }>("POST", `posts/${id}/draft/discard`, {
                    shop,
                    locale,
                    body: { base_revision: baseRevision },
                })
            ).data,
        onSuccess: (post) => primeDetail(qc, locale, post),
    });
}

/** Publishes the draft now, or schedules it with `publish_at` (`posts.publish`). */
export function usePublishPost(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostPublishResult, Error, AdminPostPublish>({
        mutationFn: async (body) =>
            (await apiMutate<{ data: AdminPostPublishResult }>("POST", `posts/${id}/publish`, { shop, locale, body })).data,
        onSuccess: (result) => primeDetail(qc, locale, result.post),
    });
}

/** Cancels a scheduled publish (`posts.publish`). */
export function useUnschedulePost(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPost, Error, void>({
        mutationFn: async () => (await apiMutate<{ data: AdminPost }>("DELETE", `posts/${id}/schedule`, { shop, locale })).data,
        onSuccess: (post) => primeDetail(qc, locale, post),
    });
}

/** "Visible on store" (`posts.publish`); the same value is a no-op server-side. */
export function usePostVisibility(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPost, Error, boolean>({
        mutationFn: async (visible) =>
            (await apiMutate<{ data: AdminPost }>("POST", `posts/${id}/visibility`, { shop, locale, body: { visible } })).data,
        onSuccess: (post) => primeDetail(qc, locale, post),
    });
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

/** Versions a page of the versions sheet's timeline holds. */
const VERSIONS_PAGE = 20;

/** A post's published versions, newest first, a page at a time («بیشتر» loads the next). */
export function usePostVersions(id: number | null) {
    const locale = useLocale() as Locale;
    return useInfiniteListQuery<AdminPostVersionSummary>({
        queryKey: [...ROOT, "versions", { locale, id }],
        pageSize: VERSIONS_PAGE,
        scope: id,
        enabled: isPostId(id),
        getId: (version) => version.id,
        fetchPage: ({ page, limit, signal }) =>
            apiGet<Paginated<AdminPostVersionSummary>>(`posts/${id}/versions`, {
                locale,
                signal,
                query: tableViewQueryToSdkQuery({ ...EMPTY_TABLE_VIEW_QUERY, page, limit }),
            }),
    });
}

/** The version published just before version number `number` (`null`: it is the first). */
export function usePreviousPostVersion(id: number | null, number: number | null) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "versions", "previous", { locale, id, number }],
        queryFn: ({ signal }) =>
            apiGet<Paginated<AdminPostVersionSummary>>(`posts/${id}/versions`, {
                locale,
                signal,
                query: tableViewQueryToSdkQuery({
                    ...EMPTY_TABLE_VIEW_QUERY,
                    page: 1,
                    limit: 1,
                    filter: [{ field: "number", op: "lt", value: number ?? 0 }],
                    sort: [{ field: "number", dir: "desc" }],
                }),
            }),
        select: (payload) => payload.data[0] ?? null,
        enabled: isPostId(id) && number !== null && number > 1,
    });
}

/**
 * One version with its body and the block diff from it to `compare`: the current draft (the
 * default), the live version, or another version's id. A diff against the draft goes stale with
 * every autosave, so it is always refetched when shown.
 */
export function usePostVersion(id: number | null, versionId: number | null, compare: "draft" | "live" | number = "draft") {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "versions", "detail", { locale, id, versionId, compare }],
        queryFn: ({ signal }) =>
            apiGet<{ data: AdminPostVersion }>(`posts/${id}/versions/${versionId}`, {
                locale,
                signal,
                query: { compare: String(compare) },
            }),
        select: (payload) => payload.data,
        enabled: isPostId(id) && isPostId(versionId),
        staleTime: compare === "draft" ? 0 : undefined,
    });
}

/**
 * Restores a version (`posts.publish`): its body and titles become the draft and go live as a new
 * `restore` version. The detail entry takes the fresh post; the versions refetch.
 */
export function useRestorePostVersion(id: number) {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostPublishResult, Error, { versionId: number; baseRevision: number }>({
        mutationFn: async ({ versionId, baseRevision }) =>
            (
                await apiMutate<{ data: AdminPostPublishResult }>("POST", `posts/${id}/versions/${versionId}/restore`, {
                    shop,
                    locale,
                    body: { base_revision: baseRevision },
                })
            ).data,
        onSuccess: (result) => primeDetail(qc, locale, result.post),
    });
}

/**
 * A fresh 30-minute storefront link to a post's draft (each click mints a new one). The post id is
 * the mutation's variable, so one hook serves a whole list.
 */
export function usePostPreviewToken() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<AdminPostPreviewToken, Error, number>({
        mutationFn: async (id) =>
            (await apiMutate<{ data: AdminPostPreviewToken }>("POST", `posts/${id}/preview-token`, { shop, locale })).data,
    });
}
