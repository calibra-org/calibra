"use client";

import type { AdminSchemas } from "@calibra/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";

export type AdminBanner = AdminSchemas["schemas"]["AdminBanner"];
export type AdminBannerPlacement = AdminSchemas["schemas"]["AdminBannerPlacement"];
export type AdminBannerCreate = AdminSchemas["schemas"]["AdminBannerCreate"];
export type AdminBannerUpdate = AdminSchemas["schemas"]["AdminBannerUpdate"];
export type BannerPlacementKey = AdminBannerPlacement["key"];

interface BannersEnvelope {
    data: AdminBanner[];
}

const ROOT = ["admin", "banners"] as const;
const PLACEMENTS_KEY = (locale: string) => [...ROOT, "placements", { locale }] as const;
const LIST_KEY = (locale: string, placement: BannerPlacementKey) => [...ROOT, "list", placement, { locale }] as const;

/** The placement registry (layout, capacity, recommended artwork sizes) with each placement's counts. */
export function useBannerPlacements() {
    const locale = useLocale();
    return useQuery({
        queryKey: PLACEMENTS_KEY(locale),
        queryFn: ({ signal }) =>
            apiGet<{ data: AdminBannerPlacement[] }>("banner-placements", { locale, signal }).then((res) => res.data),
        staleTime: 30 * 1000,
    });
}

/**
 * One placement's banners in display order (a small capped set — no pagination). Scoped to the
 * placement: another placement's rows (a different aspect ratio) are never shown as a placeholder.
 */
export function useBanners(placement: BannerPlacementKey) {
    const locale = useLocale();
    return useListQuery({
        scope: placement,
        queryKey: LIST_KEY(locale, placement),
        queryFn: ({ signal }) => apiGet<BannersEnvelope>("banners", { locale, signal, query: { placement } }),
        select: (res) => res.data,
        staleTime: 30 * 1000,
    });
}

/** Creates a banner (appended to the end of its placement); refreshes the list and the counts. */
export function useCreateBanner() {
    const locale = useLocale();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: AdminBannerCreate) => apiMutate<{ data: AdminBanner }>("POST", "banners", { locale, body }),
        onSuccess: () => qc.invalidateQueries({ queryKey: ROOT }),
    });
}

/**
 * Patches a banner. A PATCH that repeats the stored values is a server-side no-op, so the active
 * toggle can write through `useSettleMutation` without polluting the audit log.
 */
export function useUpdateBanner() {
    const locale = useLocale();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: AdminBannerUpdate }) =>
            apiMutate<{ data: AdminBanner }>("PATCH", `banners/${id}`, { locale, body }),
        onSuccess: () => qc.invalidateQueries({ queryKey: ROOT }),
    });
}

export function useDeleteBanner() {
    const locale = useLocale();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => apiMutate<unknown>("DELETE", `banners/${id}`, { locale }),
        onSuccess: () => qc.invalidateQueries({ queryKey: ROOT }),
    });
}

/**
 * Persists a placement's drag-and-drop order (`POST /admin/banners/reorder`, every id in its new
 * order). The cached list is reordered on mutate and restored on failure; pair with
 * `useSortableOrder` so a burst of drops sends one request.
 */
export function useReorderBanners(placement: BannerPlacementKey) {
    const locale = useLocale();
    const qc = useQueryClient();
    const key = LIST_KEY(locale, placement);
    return useMutation({
        mutationFn: (ids: number[]) =>
            apiMutate<BannersEnvelope>("POST", "banners/reorder", { locale, body: { placement, ids } }),
        onMutate: async (ids) => {
            await qc.cancelQueries({ queryKey: key });
            const previous = qc.getQueryData<BannersEnvelope>(key);
            if (previous) {
                const rank = new Map(ids.map((id, index) => [id, index]));
                qc.setQueryData<BannersEnvelope>(key, {
                    data: [...previous.data].sort((a, b) => (rank.get(a.id) ?? a.position) - (rank.get(b.id) ?? b.position)),
                });
            }
            return { previous };
        },
        onError: (_error, _ids, context) => {
            if (context?.previous) qc.setQueryData(key, context.previous);
        },
        onSuccess: (res) => qc.setQueryData<BannersEnvelope>(key, res),
        onSettled: () => qc.invalidateQueries({ queryKey: ROOT }),
    });
}
