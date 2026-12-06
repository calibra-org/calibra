"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { type UseQueryResult, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { useEditingLocale } from "#/components/localized";
import { localizedRowText, withTranslation } from "#/components/localized/translation-rows";
import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";
import type { AdminBrand, Paginated } from "#/lib/types";

import { deleteEach } from "../_shared/taxonomy-mutations";

type Schemas = AdminSchemas["schemas"];
type SdkAdminTaxonomy = Schemas["AdminTaxonomy"];

interface BrandListEnvelope {
    data: SdkAdminTaxonomy[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

interface BrandResourceEnvelope {
    data: SdkAdminTaxonomy;
}

function toAdminBrand(b: SdkAdminTaxonomy): AdminBrand {
    return {
        id: b.id,
        name: localizedRowText(b, "name", b.name),
        slug: localizedRowText(b, "slug", b.slug),
        productCount: b.used_count ?? 0,
        imageMediaId: b.image_media_id ?? null,
        logoUrl: b.image_url ?? null,
        description: localizedRowText(b, "description", null),
    };
}

const LIST_KEY = ["admin", "brands", "list"] as const;

export interface BrandsListParams {
    page?: number;
    limit?: number;
    search?: string;
}

/**
 * Browser-side brands list. The index endpoint carries the product count as `used_count`, so
 * {@link toAdminBrand} reads it directly — there is no per-row `/products` fan-out, and refetches
 * after a mutation keep the counts accurate.
 */
export function useBrandsList(params: BrandsListParams = {}): UseQueryResult<Paginated<AdminBrand>, Error> {
    const locale = useLocale() as Locale;
    const page = params.page ?? 1;
    const limit = params.limit ?? 200;
    const search = params.search;
    return useQuery<BrandListEnvelope, Error, Paginated<AdminBrand>>({
        queryKey: ["admin", "brands", "list", { locale, page, limit, search }],
        queryFn: () => apiGet<BrandListEnvelope>("brands", { locale, query: { page, limit, q: search } }),
        select: (payload) => ({
            data: (payload.data ?? []).map(toAdminBrand),
            meta: payload.meta ?? { page, limit, total: payload.data?.length ?? 0, lastPage: 1 },
        }),
        staleTime: 30_000,
    });
}

export interface CreateBrandInput {
    name: string;
    slug: string | null;
    description: string | null;
    imageMediaId?: number | null;
}

/**
 * Create a brand. Sends a single translation row in the active locale; the SDK schema lets the
 * `slug` default to a server-side slugify when omitted, so passing `null` is intentional when
 * the user hasn't touched the slug field.
 */
export function useCreateBrand() {
    const { editingLocale } = useEditingLocale();
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<BrandResourceEnvelope, Error, CreateBrandInput>({
        mutationFn: (input) =>
            apiMutate<BrandResourceEnvelope>("POST", "brands", {
                shop,
                locale,
                body: {
                    ...(input.imageMediaId !== undefined && input.imageMediaId !== null
                        ? { image_media_id: input.imageMediaId }
                        : {}),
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

export interface UpdateBrandInput {
    id: number;
    name: string;
    slug: string;
    description: string | null;
    /** Pass `undefined` to leave the linked media untouched, `null` to clear it. */
    imageMediaId?: number | null;
}

/**
 * Partial-update a brand via `PATCH /admin/brands/{id}`. Optimistically replaces the row in any
 * cached list snapshot so the inspector + the list reflect the change immediately; on error
 * the snapshot is restored and the query is invalidated to refetch the server's truth.
 */
export function useUpdateBrand() {
    const { editingLocale } = useEditingLocale();
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<
        BrandResourceEnvelope,
        Error,
        UpdateBrandInput,
        { previous: [readonly unknown[], BrandListEnvelope | undefined][] }
    >({
        mutationFn: ({ id, name, slug, description, imageMediaId }) =>
            apiMutate<BrandResourceEnvelope>("PATCH", `brands/${id}`, {
                shop,
                locale,
                body: {
                    ...(imageMediaId !== undefined ? { image_media_id: imageMediaId } : {}),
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
        onMutate: async ({ id, name, slug }) => {
            await queryClient.cancelQueries({ queryKey: LIST_KEY });
            const previous = queryClient.getQueriesData<BrandListEnvelope>({ queryKey: LIST_KEY });
            for (const [key, snapshot] of previous) {
                if (snapshot === undefined) continue;
                queryClient.setQueryData<BrandListEnvelope>(key, {
                    ...snapshot,
                    data: snapshot.data.map((row) => (row.id === id ? withTranslation(row, editingLocale, { name, slug }) : row)),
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
 * Soft-delete a brand. `DELETE /admin/brands/{id}` detaches the brand from every product
 * upstream, so we drop the row from the cache immediately. Errors restore the snapshot.
 */
export function useDeleteBrand() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<void, Error, { id: number }, { previous: [readonly unknown[], BrandListEnvelope | undefined][] }>({
        mutationFn: async ({ id }) => {
            await apiMutate<void>("DELETE", `brands/${id}`, { shop, locale });
        },
        onMutate: async ({ id }) => {
            await queryClient.cancelQueries({ queryKey: LIST_KEY });
            const previous = queryClient.getQueriesData<BrandListEnvelope>({ queryKey: LIST_KEY });
            for (const [key, snapshot] of previous) {
                if (snapshot === undefined) continue;
                queryClient.setQueryData<BrandListEnvelope>(key, {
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
 * Sequentially soft-delete a batch of brands. Sequential rather than parallel keeps the
 * upstream's per-request rate accounting honest. The mutation resolves when every row is
 * acknowledged; partial failure still benefits from optimistic removal of the rows that
 * succeeded.
 */
export function useBulkDeleteBrands() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<void, Error, { ids: number[] }, { previous: [readonly unknown[], BrandListEnvelope | undefined][] }>({
        mutationFn: async ({ ids }) => {
            await deleteEach(ids, (id) => apiMutate<void>("DELETE", `brands/${id}`, { shop, locale }));
        },
        onMutate: async ({ ids }) => {
            await queryClient.cancelQueries({ queryKey: LIST_KEY });
            const previous = queryClient.getQueriesData<BrandListEnvelope>({ queryKey: LIST_KEY });
            const drop = new Set(ids);
            for (const [key, snapshot] of previous) {
                if (snapshot === undefined) continue;
                queryClient.setQueryData<BrandListEnvelope>(key, {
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
