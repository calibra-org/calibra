"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";

type SdkStatus = "pending" | "approved" | "spam" | "trash";

/**
 * Single-review moderation. Wraps `PATCH /admin/reviews/{id}` and also supports field-level
 * edits (rating / body / verified) used by the inline Quick Edit panel.
 */
export interface ModeratePayload {
    id: number;
    status?: SdkStatus;
    rating?: number;
    body?: string;
    verified?: boolean;
}

export function useModerateReview() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();

    return useMutation<unknown, Error, ModeratePayload>({
        mutationFn: ({ id, ...payload }) => apiMutate<unknown>("PATCH", `reviews/${id}`, { shop, locale, body: payload }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["admin", "reviews", "list"] });
            void queryClient.invalidateQueries({ queryKey: ["admin", "review-counts"] });
        },
    });
}

/**
 * Bulk moderate — issues sequential PATCH calls because the API has no batch endpoint.
 * TODO(api): expose `POST /admin/reviews/batch` so this can become a single round-trip.
 */
export function useBulkModerateReviews() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<unknown, Error, { ids: number[]; status: SdkStatus }>({
        mutationFn: async ({ ids, status }) => {
            for (const id of ids) {
                await apiMutate<unknown>("PATCH", `reviews/${id}`, { shop, locale, body: { status } });
            }
            return undefined;
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["admin", "reviews", "list"] });
            void queryClient.invalidateQueries({ queryKey: ["admin", "review-counts"] });
        },
    });
}

/**
 * Move one or more reviews to Trash — a real moderation state on the API (`status: trash`),
 * not a client-side flag. Issues sequential PATCH calls (no batch endpoint yet).
 */
export function useTrashReviews() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<unknown, Error, { ids: number[] }>({
        mutationFn: async ({ ids }) => {
            for (const id of ids) {
                await apiMutate<unknown>("PATCH", `reviews/${id}`, { shop, locale, body: { status: "trash" } });
            }
            return undefined;
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["admin", "reviews", "list"] });
            void queryClient.invalidateQueries({ queryKey: ["admin", "review-counts"] });
        },
    });
}

/** Restore one or more reviews out of Trash/Spam back to `pending` for re-moderation. */
export function useRestoreReviews() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<unknown, Error, { ids: number[] }>({
        mutationFn: async ({ ids }) => {
            for (const id of ids) {
                await apiMutate<unknown>("PATCH", `reviews/${id}`, { shop, locale, body: { status: "pending" } });
            }
            return undefined;
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["admin", "reviews", "list"] });
            void queryClient.invalidateQueries({ queryKey: ["admin", "review-counts"] });
        },
    });
}

/** Hard-delete one or more reviews via `DELETE /admin/reviews/{id}` — permanent removal from Spam / Trash. */
export function useDeleteReviews() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<unknown, Error, { ids: number[] }>({
        mutationFn: async ({ ids }) => {
            for (const id of ids) {
                await apiMutate<unknown>("DELETE", `reviews/${id}`, { shop, locale });
            }
            return undefined;
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["admin", "reviews", "list"] });
            void queryClient.invalidateQueries({ queryKey: ["admin", "review-counts"] });
        },
    });
}

/**
 * Persist the shop's public reply: `POST /admin/reviews/{id}/reply` writes (create or replace), an
 * emptied textarea on a review that had a reply sends `DELETE`. Unchanged text sends nothing — the
 * API would treat it as a no-op anyway.
 */
export function useSaveReviewReply() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<unknown, Error, { id: number; body: string; previous: string | null }>({
        mutationFn: async ({ id, body, previous }) => {
            const next = body.trim();
            if (next === (previous ?? "").trim()) return undefined;
            if (next.length === 0) return apiMutate<unknown>("DELETE", `reviews/${id}/reply`, { shop, locale });
            return apiMutate<unknown>("POST", `reviews/${id}/reply`, { shop, locale, body: { body: next } });
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["admin", "reviews", "list"] });
        },
    });
}

/**
 * Publish an AI app's draft reply: `POST /admin/reviews/{id}/reply/publish` makes it public
 * (`docs/mcp.md` §3.4). A person's decision only; the route refuses AI apps. Publishing a reply
 * that is already public is a no-op on the API.
 */
export function usePublishReviewReply() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<unknown, Error, { id: number }>({
        mutationFn: ({ id }) => apiMutate<unknown>("POST", `reviews/${id}/reply/publish`, { shop, locale }),
        /** The sheet reads a review opened by link from its own `one` query, so both drop the draft pill. */
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["admin", "reviews", "list"] });
            void queryClient.invalidateQueries({ queryKey: ["admin", "reviews", "one"] });
        },
    });
}
