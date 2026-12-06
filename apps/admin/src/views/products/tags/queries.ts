"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { type UseQueryResult, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { useEditingLocale } from "#/components/localized";
import { localizedRowText, withTranslation } from "#/components/localized/translation-rows";
import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";
import type { AdminTag, Paginated } from "#/lib/types";

import { deleteEach } from "../_shared/taxonomy-mutations";

type Schemas = AdminSchemas["schemas"];
type SdkAdminTaxonomy = Schemas["AdminTaxonomy"];

interface TagListEnvelope {
    data: SdkAdminTaxonomy[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

interface TagResourceEnvelope {
    data: SdkAdminTaxonomy;
}

/** Each language's own name, slug and description, from the row's translations. */
function toAdminTag(t: SdkAdminTaxonomy): AdminTag {
    return {
        id: t.id,
        name: localizedRowText(t, "name", t.name),
        slug: localizedRowText(t, "slug", t.slug),
        description: localizedRowText(t, "description", null),
        productCount: t.used_count ?? 0,
    };
}

const LIST_KEY = ["admin", "tags", "list"] as const;

export interface TagsListParams {
    page?: number;
    limit?: number;
    search?: string;
}

/**
 * Browser-side tags list. The index endpoint carries the product count as `used_count`, so
 * {@link toAdminTag} reads it directly — there is no per-row `/products` fan-out, and refetches
 * after a mutation keep the counts accurate.
 */
export function useTagsList(params: TagsListParams = {}): UseQueryResult<Paginated<AdminTag>, Error> {
    const locale = useLocale() as Locale;
    const page = params.page ?? 1;
    const limit = params.limit ?? 200;
    const search = params.search;
    return useQuery<TagListEnvelope, Error, Paginated<AdminTag>>({
        queryKey: ["admin", "tags", "list", { locale, page, limit, search }],
        queryFn: () => apiGet<TagListEnvelope>("tags", { locale, query: { page, limit, q: search } }),
        select: (payload) => ({
            data: (payload.data ?? []).map(toAdminTag),
            meta: payload.meta ?? { page, limit, total: payload.data?.length ?? 0, lastPage: 1 },
        }),
        staleTime: 30_000,
    });
}

export interface CreateTagInput {
    name: string;
    slug: string | null;
    description: string | null;
}

/**
 * Create a tag. Sends a single translation row in the editing language (other languages are never sent, so they stay as stored); the SDK schema lets the
 * `slug` default to a server-side slugify when omitted, so passing `null` is intentional when
 * the user hasn't touched the slug field.
 */
export function useCreateTag() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const { editingLocale } = useEditingLocale();
    return useMutation<TagResourceEnvelope, Error, CreateTagInput>({
        mutationFn: (input) =>
            apiMutate<TagResourceEnvelope>("POST", "tags", {
                shop,
                locale,
                body: {
                    translations: [
                        {
                            locale: editingLocale,
                            name: input.name,
                            ...(input.slug !== null && input.slug.length > 0 ? { slug: input.slug } : {}),
                            ...(input.description !== null && input.description.length > 0
                                ? { description: input.description }
                                : {}),
                        },
                    ],
                },
            }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
        },
    });
}

export interface UpdateTagInput {
    id: number;
    name: string;
    slug: string;
    description: string | null;
}

/**
 * Partial-update a tag via `PATCH /admin/tags/{id}`. Optimistically replaces the row in any
 * cached list snapshot so the inspector + the list reflect the change immediately; on error
 * the snapshot is restored and the query is invalidated to refetch the server's truth.
 */
export function useUpdateTag() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const { editingLocale } = useEditingLocale();
    return useMutation<
        TagResourceEnvelope,
        Error,
        UpdateTagInput,
        { previous: [readonly unknown[], TagListEnvelope | undefined][] }
    >({
        mutationFn: ({ id, name, slug, description }) =>
            apiMutate<TagResourceEnvelope>("PATCH", `tags/${id}`, {
                shop,
                locale,
                body: {
                    translations: [
                        {
                            locale: editingLocale,
                            name,
                            ...(slug.length > 0 ? { slug } : {}),
                            ...(description !== null && description.length > 0 ? { description } : {}),
                        },
                    ],
                },
            }),
        onMutate: async ({ id, name, slug, description }) => {
            await queryClient.cancelQueries({ queryKey: LIST_KEY });
            const previous = queryClient.getQueriesData<TagListEnvelope>({ queryKey: LIST_KEY });
            for (const [key, snapshot] of previous) {
                if (snapshot === undefined) continue;
                queryClient.setQueryData<TagListEnvelope>(key, {
                    ...snapshot,
                    data: snapshot.data.map((row) =>
                        row.id === id ? withTranslation(row, editingLocale, { name, slug, description }) : row,
                    ),
                });
            }
            return { previous };
        },
        onError: (_error, _vars, context) => {
            if (context === undefined) return;
            for (const [key, snapshot] of context.previous) queryClient.setQueryData(key, snapshot);
        },
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
        },
    });
}

/**
 * Soft-delete a tag. `DELETE /admin/tags/{id}` detaches the tag from every product upstream,
 * so we drop the row from the cache immediately. Errors restore the snapshot.
 */
export function useDeleteTag() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<void, Error, { id: number }, { previous: [readonly unknown[], TagListEnvelope | undefined][] }>({
        mutationFn: async ({ id }) => {
            await apiMutate<void>("DELETE", `tags/${id}`, { shop, locale });
        },
        onMutate: async ({ id }) => {
            await queryClient.cancelQueries({ queryKey: LIST_KEY });
            const previous = queryClient.getQueriesData<TagListEnvelope>({ queryKey: LIST_KEY });
            for (const [key, snapshot] of previous) {
                if (snapshot === undefined) continue;
                queryClient.setQueryData<TagListEnvelope>(key, {
                    ...snapshot,
                    data: snapshot.data.filter((row) => row.id !== id),
                });
            }
            return { previous };
        },
        onError: (_error, _vars, context) => {
            if (context === undefined) return;
            for (const [key, snapshot] of context.previous) queryClient.setQueryData(key, snapshot);
        },
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
        },
    });
}

/**
 * Sequentially soft-delete a batch of tags. Sequential rather than parallel keeps the
 * upstream's per-request rate accounting honest, and matches the bulk-trash hook used by
 * the products list. The mutation resolves when every row is acknowledged; partial failure
 * still benefits from optimistic removal of the rows that succeeded.
 */
export function useBulkDeleteTags() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<void, Error, { ids: number[] }, { previous: [readonly unknown[], TagListEnvelope | undefined][] }>({
        mutationFn: async ({ ids }) => {
            await deleteEach(ids, (id) => apiMutate<void>("DELETE", `tags/${id}`, { shop, locale }));
        },
        onMutate: async ({ ids }) => {
            await queryClient.cancelQueries({ queryKey: LIST_KEY });
            const previous = queryClient.getQueriesData<TagListEnvelope>({ queryKey: LIST_KEY });
            const drop = new Set(ids);
            for (const [key, snapshot] of previous) {
                if (snapshot === undefined) continue;
                queryClient.setQueryData<TagListEnvelope>(key, {
                    ...snapshot,
                    data: snapshot.data.filter((row) => !drop.has(row.id)),
                });
            }
            return { previous };
        },
        onError: (_error, _vars, context) => {
            if (context === undefined) return;
            for (const [key, snapshot] of context.previous) queryClient.setQueryData(key, snapshot);
        },
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
        },
    });
}
