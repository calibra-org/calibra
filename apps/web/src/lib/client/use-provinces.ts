"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import type { Region } from "#/lib/data";

import { keys } from "./keys";

/**
 * The provinces a shopper can deliver to. `initial` is the server's list when the render already
 * had it (non-empty); otherwise it is fetched once from `/api/regions` and kept for the visit
 * (platform reference data that never changes during one).
 */
export function useProvinces(initial: readonly Region[]): { regions: readonly Region[]; loading: boolean } {
    const locale = useLocale();
    const { data, isPending } = useQuery<Region[]>({
        queryKey: keys.provinces(locale),
        queryFn: async ({ signal }) => {
            const res = await fetch(`/api/regions?locale=${locale}`, { signal });
            if (!res.ok) throw new Error(`regions ${res.status}`);
            return ((await res.json()) as { data: Region[] }).data;
        },
        enabled: initial.length === 0,
        staleTime: Number.POSITIVE_INFINITY,
        gcTime: Number.POSITIVE_INFINITY,
    });
    if (initial.length > 0) return { regions: initial, loading: false };
    return { regions: data ?? [], loading: isPending };
}
