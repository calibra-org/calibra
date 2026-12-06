"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";

export type AdminDeal = AdminSchemas["schemas"]["AdminDeal"];
export type AdminDealStatus = AdminSchemas["schemas"]["AdminDealStatus"];
export type AdminDealCounts = AdminSchemas["schemas"]["AdminDealCounts"];
export type AdminDealList = AdminSchemas["schemas"]["AdminDealList"];
export type AdminDealCreate = AdminSchemas["schemas"]["AdminDealCreate"];
export type AdminDealUpdate = AdminSchemas["schemas"]["AdminDealUpdate"];
export type AdminDealBulkRequest = AdminSchemas["schemas"]["AdminDealBulkRequest"];
export type AdminDealBulkRow = AdminSchemas["schemas"]["AdminDealBulkRow"];
export type AdminCollection = AdminSchemas["schemas"]["AdminCollection"];
export type AdminCollectionCreate = AdminSchemas["schemas"]["AdminCollectionCreate"];
export type AdminCollectionUpdate = AdminSchemas["schemas"]["AdminCollectionUpdate"];
export type AdminCollectionPreview = AdminSchemas["schemas"]["AdminCollectionPreview"];
export type CollectionRules = AdminSchemas["schemas"]["CollectionRules"];

/** The deals list filter: every deal, or one status. */
export type DealFilter = AdminDealStatus | "all";

const DEALS = ["admin", "deals"] as const;
const COLLECTIONS = ["admin", "collections"] as const;
const DEALS_KEY = (locale: string, status: DealFilter) => [...DEALS, "list", status, { locale }] as const;
const COLLECTIONS_KEY = (locale: string) => [...COLLECTIONS, "list", { locale }] as const;

/**
 * The deals in their drag-and-drop order (the whole set — the order is the merchandising, so no
 * pagination), optionally one status, with the per-status counts for the tabs.
 */
export function useDeals(status: DealFilter) {
    const locale = useLocale();
    return useListQuery({
        queryKey: DEALS_KEY(locale, status),
        queryFn: ({ signal }) => apiGet<AdminDealList>("deals", { locale, signal, query: status === "all" ? {} : { status } }),
        staleTime: 15 * 1000,
    });
}

/**
 * One deal (`GET deals/:id`) for its detail sheet. Seeded from whichever cached deals list already
 * holds the row, so a sheet opened from the list paints at once; a deep link fetches it.
 */
export function useDeal(id: number | null) {
    const locale = useLocale();
    const qc = useQueryClient();
    return useQuery({
        queryKey: [...DEALS, "detail", id, { locale }],
        queryFn: ({ signal }) => apiGet<{ data: AdminDeal }>(`deals/${id}`, { locale, signal }).then((res) => res.data),
        enabled: id !== null,
        initialData: () => {
            for (const [, list] of qc.getQueriesData<AdminDealList>({ queryKey: [...DEALS, "list"] })) {
                const row = list?.data.find((deal) => deal.id === id);
                if (row !== undefined) return row;
            }
            return undefined;
        },
        initialDataUpdatedAt: () => qc.getQueryState([...DEALS, "list", "all", { locale }])?.dataUpdatedAt,
        staleTime: 15 * 1000,
    });
}

export function useCreateDeal() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: AdminDealCreate) => apiMutate<{ data: AdminDeal }>("POST", "deals", { shop, locale, body }),
        onSuccess: () => qc.invalidateQueries({ queryKey: DEALS }),
    });
}

/**
 * Patches a deal. A PATCH that repeats the stored values is a server-side no-op, so the row's active
 * switch writes through `useSettleMutation` without polluting the audit log.
 */
export function useUpdateDeal() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: AdminDealUpdate }) =>
            apiMutate<{ data: AdminDeal }>("PATCH", `deals/${id}`, { shop, locale, body }),
        onSuccess: () => qc.invalidateQueries({ queryKey: DEALS }),
    });
}

export function useDeleteDeal() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => apiMutate<unknown>("DELETE", `deals/${id}`, { shop, locale }),
        onSuccess: () => qc.invalidateQueries({ queryKey: DEALS }),
    });
}

/** Bulk add (or, with `dry_run`, preview the computed prices without writing). */
export function useBulkDeals() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: AdminDealBulkRequest) =>
            apiMutate<{ data: AdminDealBulkRow[] }>("POST", "deals/bulk", { shop, locale, body }).then((res) => res.data),
        onSuccess: (_rows, body) => {
            if (!body.dry_run) void qc.invalidateQueries({ queryKey: DEALS });
        },
    });
}

/**
 * Persists the deals' drag-and-drop order (every id, new order). The cached "all" list is reordered
 * on mutate and restored on failure; pair with `useSortableOrder` so a burst of drops sends one request.
 */
export function useReorderDeals() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    const key = DEALS_KEY(locale, "all");
    return useMutation({
        mutationFn: (ids: number[]) => apiMutate<AdminDealList>("POST", "deals/reorder", { shop, locale, body: { ids } }),
        onMutate: async (ids) => {
            await qc.cancelQueries({ queryKey: key });
            const previous = qc.getQueryData<AdminDealList>(key);
            if (previous) {
                const rank = new Map(ids.map((id, index) => [id, index]));
                qc.setQueryData<AdminDealList>(key, {
                    ...previous,
                    data: [...previous.data].sort((a, b) => (rank.get(a.id) ?? a.position) - (rank.get(b.id) ?? b.position)),
                });
            }
            return { previous };
        },
        onError: (_error, _ids, context) => {
            if (context?.previous) qc.setQueryData(key, context.previous);
        },
        onSuccess: (res) => qc.setQueryData<AdminDealList>(key, res),
        onSettled: () => qc.invalidateQueries({ queryKey: DEALS }),
    });
}

/** Every collection in its drag-and-drop order (also the home rail order). */
export function useCollections() {
    const locale = useLocale();
    return useListQuery({
        queryKey: COLLECTIONS_KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: AdminCollection[] }>("collections", { locale, signal }),
        select: (res) => res.data,
        staleTime: 15 * 1000,
    });
}

export function useCollection(id: number | null) {
    const locale = useLocale();
    return useQuery({
        queryKey: [...COLLECTIONS, "detail", id, { locale }],
        queryFn: ({ signal }) => apiGet<{ data: AdminCollection }>(`collections/${id}`, { locale, signal }),
        select: (res) => res.data,
        enabled: id !== null,
    });
}

export function useSaveCollection() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ id, body }: { id: number | null; body: AdminCollectionCreate | AdminCollectionUpdate }) =>
            id === null
                ? apiMutate<{ data: AdminCollection }>("POST", "collections", { shop, locale, body })
                : apiMutate<{ data: AdminCollection }>("PATCH", `collections/${id}`, { shop, locale, body }),
        onSuccess: () => qc.invalidateQueries({ queryKey: COLLECTIONS }),
    });
}

export function useDeleteCollection() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => apiMutate<unknown>("DELETE", `collections/${id}`, { shop, locale }),
        onSuccess: () => qc.invalidateQueries({ queryKey: COLLECTIONS }),
    });
}

export function useReorderCollections() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    const key = COLLECTIONS_KEY(locale);
    return useMutation({
        mutationFn: (ids: number[]) =>
            apiMutate<{ data: AdminCollection[] }>("POST", "collections/reorder", { shop, locale, body: { ids } }),
        onMutate: async (ids) => {
            await qc.cancelQueries({ queryKey: key });
            const previous = qc.getQueryData<{ data: AdminCollection[] }>(key);
            if (previous) {
                const rank = new Map(ids.map((id, index) => [id, index]));
                qc.setQueryData(key, {
                    data: [...previous.data].sort((a, b) => (rank.get(a.id) ?? a.position) - (rank.get(b.id) ?? b.position)),
                });
            }
            return { previous };
        },
        onError: (_error, _ids, context) => {
            if (context?.previous) qc.setQueryData(key, context.previous);
        },
        onSuccess: (res) => qc.setQueryData(key, res),
        onSettled: () => qc.invalidateQueries({ queryKey: COLLECTIONS }),
    });
}

/** What a rule set matches right now (count + first products) — the rule builder's live preview. */
export function useCollectionPreview(rules: CollectionRules | null) {
    const locale = useLocale();
    const shop = useShopSlug();
    return useQuery({
        queryKey: [...COLLECTIONS, "preview", rules, { locale }],
        queryFn: () =>
            apiMutate<{ data: AdminCollectionPreview }>("POST", "collections/preview", { shop, locale, body: { rules } }).then(
                (res) => res.data,
            ),
        enabled: rules !== null,
        placeholderData: (previous) => previous,
        staleTime: 10 * 1000,
    });
}
