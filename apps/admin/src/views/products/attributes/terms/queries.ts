"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { type UseQueryResult, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { useEditingLocale } from "#/components/localized";
import { localizedRowText, withTranslation } from "#/components/localized/translation-rows";
import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";
import type { AdminAttributeTerm } from "#/lib/types";

import { deleteEach } from "../../_shared/taxonomy-mutations";

type Schemas = AdminSchemas["schemas"];
type SdkAdminTaxonomy = Schemas["AdminTaxonomy"];

interface TermListEnvelope {
    data: SdkAdminTaxonomy[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

interface TermResourceEnvelope {
    data: SdkAdminTaxonomy;
}

/** `#rrggbb` from the term payload's `color_hex` (sent for every term, `null` when unset; not in the shared taxonomy schema). */
function colorHexOf(t: SdkAdminTaxonomy): string | null {
    const value = (t as { color_hex?: unknown }).color_hex;
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : null;
}

function toAdminTerm(attributeId: number, t: SdkAdminTaxonomy): AdminAttributeTerm {
    return {
        id: t.id,
        attributeId,
        name: localizedRowText(t, "name", t.name),
        slug: t.slug,
        colorHex: colorHexOf(t),
        description: localizedRowText(t, "description", null),
    };
}

const listKey = (attributeId: number) => ["admin", "attribute-terms", attributeId, "list"] as const;

export interface TermsListParams {
    attributeId: number;
    page?: number;
    limit?: number;
    search?: string;
}

/**
 * Browser-side terms list scoped to a single attribute. The page seeds the cache with the SSR
 * snapshot. Refetches after a mutation rely on the live API listing — no product-count
 * fan-out today (terms don't carry product attachments in the index payload).
 */
export function useAttributeTermsList(params: TermsListParams): UseQueryResult<AdminAttributeTerm[], Error> {
    const locale = useLocale() as Locale;
    const { attributeId } = params;
    const page = params.page ?? 1;
    const limit = params.limit ?? 200;
    const search = params.search;
    return useQuery<TermListEnvelope, Error, AdminAttributeTerm[]>({
        queryKey: ["admin", "attribute-terms", attributeId, "list", { locale, page, limit, search }],
        queryFn: () =>
            apiGet<TermListEnvelope>(`attributes/${attributeId}/terms`, {
                locale,
                query: { page, limit, q: search },
            }),
        select: (payload) => (payload.data ?? []).map((row) => toAdminTerm(attributeId, row)),
        staleTime: 30_000,
    });
}

/**
 * Persists the manual (`order_by = menu_order`) order of an attribute's terms in one
 * `POST /admin/attributes/:id/terms/reorder`. Every cached list page of the attribute is reordered
 * on mutate and restored on failure; pair it with `useSortableOrder`.
 */
export function useReorderAttributeTerms(attributeId: number) {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const key = listKey(attributeId);
    return useMutation({
        mutationFn: (ids: number[]) =>
            apiMutate<TermListEnvelope>("POST", `attributes/${attributeId}/terms/reorder`, { shop, locale, body: { ids } }),
        onMutate: async (ids) => {
            await queryClient.cancelQueries({ queryKey: key });
            const previous = queryClient.getQueriesData<TermListEnvelope>({ queryKey: key });
            const rank = new Map(ids.map((id, index) => [id, index]));
            queryClient.setQueriesData<TermListEnvelope>({ queryKey: key }, (current) =>
                current === undefined
                    ? current
                    : {
                          ...current,
                          data: [...current.data].sort(
                              (a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
                          ),
                      },
            );
            return { previous };
        },
        onError: (_error, _ids, context) => {
            for (const [queryKey, data] of context?.previous ?? []) queryClient.setQueryData(queryKey, data);
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
    });
}

export interface CreateTermInput {
    attributeId: number;
    name: string;
    slug: string | null;
    description: string | null;
}

/**
 * Create a term under an attribute. Sends one translation row in the active locale; the SDK
 * lets the server fall back to a slugify on omitted `slug`, so passing `null` is intentional.
 */
export function useCreateAttributeTerm() {
    const { editingLocale } = useEditingLocale();
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<TermResourceEnvelope, Error, CreateTermInput>({
        mutationFn: (input) =>
            apiMutate<TermResourceEnvelope>("POST", `attributes/${input.attributeId}/terms`, {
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
        onSuccess: (_data, vars) => {
            void queryClient.invalidateQueries({ queryKey: listKey(vars.attributeId) });
        },
    });
}

export interface UpdateTermInput {
    attributeId: number;
    id: number;
    name: string;
    slug: string;
    description: string | null;
}

/** Partial-update a term. Optimistic replace mirrors the tags / brands pattern. */
export function useUpdateAttributeTerm() {
    const { editingLocale } = useEditingLocale();
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<
        TermResourceEnvelope,
        Error,
        UpdateTermInput,
        { previous: [readonly unknown[], TermListEnvelope | undefined][] }
    >({
        mutationFn: ({ attributeId, id, name, slug, description }) =>
            apiMutate<TermResourceEnvelope>("PATCH", `attributes/${attributeId}/terms/${id}`, {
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
        onMutate: async ({ attributeId, id, name, slug }) => {
            const key = listKey(attributeId);
            await queryClient.cancelQueries({ queryKey: key });
            const previous = queryClient.getQueriesData<TermListEnvelope>({ queryKey: key });
            for (const [k, snapshot] of previous) {
                if (snapshot === undefined) continue;
                queryClient.setQueryData<TermListEnvelope>(k, {
                    ...snapshot,
                    data: snapshot.data.map((row) => (row.id === id ? withTranslation(row, editingLocale, { name, slug }) : row)),
                });
            }
            return { previous };
        },
        onError: (_error, _vars, context) => {
            if (context === undefined) return;
            for (const [k, snapshot] of context.previous) queryClient.setQueryData(k, snapshot);
        },
        onSettled: (_data, _error, vars) => {
            void queryClient.invalidateQueries({ queryKey: listKey(vars.attributeId) });
        },
    });
}

/** Delete a single term. */
export function useDeleteAttributeTerm() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<
        void,
        Error,
        { attributeId: number; id: number },
        { previous: [readonly unknown[], TermListEnvelope | undefined][] }
    >({
        mutationFn: async ({ attributeId, id }) => {
            await apiMutate<void>("DELETE", `attributes/${attributeId}/terms/${id}`, { shop, locale });
        },
        onMutate: async ({ attributeId, id }) => {
            const key = listKey(attributeId);
            await queryClient.cancelQueries({ queryKey: key });
            const previous = queryClient.getQueriesData<TermListEnvelope>({ queryKey: key });
            for (const [k, snapshot] of previous) {
                if (snapshot === undefined) continue;
                queryClient.setQueryData<TermListEnvelope>(k, {
                    ...snapshot,
                    data: snapshot.data.filter((row) => row.id !== id),
                });
            }
            return { previous };
        },
        onError: (_error, _vars, context) => {
            if (context === undefined) return;
            for (const [k, snapshot] of context.previous) queryClient.setQueryData(k, snapshot);
        },
        onSettled: (_data, _error, vars) => {
            void queryClient.invalidateQueries({ queryKey: listKey(vars.attributeId) });
        },
    });
}

/** Sequentially delete a batch of terms under one attribute. */
export function useBulkDeleteAttributeTerms() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<
        void,
        Error,
        { attributeId: number; ids: number[] },
        { previous: [readonly unknown[], TermListEnvelope | undefined][] }
    >({
        mutationFn: async ({ attributeId, ids }) => {
            await deleteEach(ids, (id) => apiMutate<void>("DELETE", `attributes/${attributeId}/terms/${id}`, { shop, locale }));
        },
        onMutate: async ({ attributeId, ids }) => {
            const key = listKey(attributeId);
            await queryClient.cancelQueries({ queryKey: key });
            const previous = queryClient.getQueriesData<TermListEnvelope>({ queryKey: key });
            const drop = new Set(ids);
            for (const [k, snapshot] of previous) {
                if (snapshot === undefined) continue;
                queryClient.setQueryData<TermListEnvelope>(k, {
                    ...snapshot,
                    data: snapshot.data.filter((row) => !drop.has(row.id)),
                });
            }
            return { previous };
        },
        onError: (_error, _vars, context) => {
            if (context === undefined) return;
            for (const [k, snapshot] of context.previous) queryClient.setQueryData(k, snapshot);
        },
        onSettled: (_data, _error, vars) => {
            void queryClient.invalidateQueries({ queryKey: listKey(vars.attributeId) });
        },
    });
}
