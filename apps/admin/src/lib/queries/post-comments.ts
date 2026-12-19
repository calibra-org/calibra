"use client";

import type { Locale } from "@raayti/shared/i18n";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import type {
    AdminPostComment,
    AdminPostCommentBulkAction,
    AdminPostCommentBulkResult,
    AdminPostCommentCounts,
    AdminPostCommentDetail,
    AdminPostCommentStatus,
} from "#/lib/posts/comments";
import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";
import { type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";
import type { Paginated } from "#/lib/types";

/**
 * The blog comments moderation queue «دیدگاه‌ها»: the TableView list (status tabs and the post scope
 * ride `filter[]`, the folded search is `q`), the per-status counts, one comment with its thread, and
 * the writes (moderate, delete, the shop's reply, bulk). Every write passes its shop and refreshes the
 * queue, the counts (the nav badge too) and the posts (their comment counts).
 */

const ROOT = ["admin", "post-comments"] as const;

/** The nav badge's key: the pending count, shared with the list's tab strip through {@link invalidateComments}. */
const PENDING_KEY = (locale: Locale) => [...ROOT, "pending", { locale }] as const;

function invalidateComments(qc: QueryClient) {
    void qc.invalidateQueries({ queryKey: ROOT });
    void qc.invalidateQueries({ queryKey: ["admin", "posts"] });
}

/** One page of the queue. */
export function usePostCommentsList(query: TableViewQuery, q: string) {
    const locale = useLocale() as Locale;
    const sdkQuery = tableViewQueryToSdkQuery(query, { q: q.trim() || undefined });
    return useListQuery<
        { data: AdminPostComment[]; meta?: Paginated<AdminPostComment>["meta"] },
        Error,
        Paginated<AdminPostComment>
    >({
        queryKey: [...ROOT, "list", { locale, sdkQuery }],
        queryFn: ({ signal }) => apiGet("post-comments", { locale, signal, query: sdkQuery }),
        select: (payload) => ({
            data: payload.data ?? [],
            meta: payload.meta ?? { page: query.page, limit: query.limit, total: payload.data?.length ?? 0, lastPage: 1 },
        }),
    });
}

/** Comments per status under the list's other filters and search (the tab strip). */
export function usePostCommentCounts(query: TableViewQuery, q: string) {
    const locale = useLocale() as Locale;
    const sdkQuery = tableViewQueryToSdkQuery({ ...query, page: 1 }, { q: q.trim() || undefined });
    return useQuery({
        queryKey: [...ROOT, "counts", { locale, sdkQuery }],
        queryFn: ({ signal }) =>
            apiGet<{ data: AdminPostCommentCounts }>("post-comments/counts", { locale, signal, query: sdkQuery }),
        select: (payload) => payload.data,
        placeholderData: (previous) => previous,
    });
}

/** Comments waiting for a moderator, for the sidebar's chip. */
export function usePostCommentsPendingCount(options: { staleTime?: number; refetchOnWindowFocus?: boolean } = {}) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: PENDING_KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: AdminPostCommentCounts }>("post-comments/counts", { locale, signal }),
        select: (payload) => payload.data.pending,
        ...options,
    });
}

/** One comment with its thread and post, for its sheet; `placeholder` (the list row) shows at once. */
export function usePostComment(id: number | null) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: [...ROOT, "detail", { locale, id }],
        queryFn: ({ signal }) => apiGet<{ data: AdminPostCommentDetail }>(`post-comments/${id}`, { locale, signal }),
        select: (payload) => payload.data,
        enabled: id !== null,
    });
}

/** Moderates one comment (`approved` / `rejected` / `spam` / back to `pending`); the same status is a no-op. */
export function useModeratePostComment() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostComment, Error, { id: number; status: AdminPostCommentStatus }>({
        mutationFn: async ({ id, status }) =>
            (await apiMutate<{ data: AdminPostComment }>("PATCH", `post-comments/${id}`, { shop, locale, body: { status } }))
                .data,
        onSettled: () => invalidateComments(qc),
    });
}

/** Deletes a comment for good (a thread root takes its replies with it). */
export function useDeletePostComment() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<void, Error, number>({
        mutationFn: (id) => apiMutate<void>("DELETE", `post-comments/${id}`, { shop, locale }),
        onSettled: () => invalidateComments(qc),
    });
}

/** The shop's public reply under the comment's thread (published at once; a pending root is approved). */
export function useReplyToPostComment() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostComment, Error, { id: number; body: string }>({
        mutationFn: async ({ id, body }) =>
            (await apiMutate<{ data: AdminPostComment }>("POST", `post-comments/${id}/reply`, { shop, locale, body: { body } }))
                .data,
        onSettled: () => invalidateComments(qc),
    });
}

/** Approve / reject / spam / delete many at once; each id reports on its own. */
export function useBulkPostComments() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation<AdminPostCommentBulkResult, Error, { action: AdminPostCommentBulkAction; ids: number[] }>({
        mutationFn: async (body) =>
            (await apiMutate<{ data: AdminPostCommentBulkResult }>("POST", "post-comments/bulk", { shop, locale, body })).data,
        onSettled: () => invalidateComments(qc),
    });
}
