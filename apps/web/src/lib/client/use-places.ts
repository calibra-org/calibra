"use client";

import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCallback } from "react";

import type { ProvincePlaces } from "#/lib/data/public/shop";

import { bffUrl, fetchBff } from "./bff";
import { keys } from "./keys";

const placesQuery = (locale: string) =>
    queryOptions({
        queryKey: keys.places(locale),
        queryFn: ({ signal }) => fetchBff<ProvincePlaces[]>(bffUrl("/api/regions/places", locale), signal),
        staleTime: Number.POSITIVE_INFINITY,
        gcTime: Number.POSITIVE_INFINITY,
    });

/** Every province with its cities, loaded once per visit (reference data that never changes during one). */
export function usePlaces() {
    return useQuery(placesQuery(useLocale()));
}

/** Starts loading the places ahead of the picker (on hover, focus or press); a no-op once they are there. */
export function useWarmPlaces(): () => void {
    const client = useQueryClient();
    const locale = useLocale();
    return useCallback(() => void client.prefetchQuery(placesQuery(locale)), [client, locale]);
}
