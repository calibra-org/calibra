"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";

export type AdminGeneralSettings = AdminSchemas["schemas"]["AdminGeneralSettings"];
export type AdminGeneralSettingsUpdate = AdminSchemas["schemas"]["AdminGeneralSettingsUpdate"];

const KEY = (locale: string) => ["admin", "settings", "general", { locale }] as const;

/** Reads the General-tab settings + option lists through the same-origin admin proxy. */
export function useGeneralSettings({ observeOnly = false }: { observeOnly?: boolean } = {}) {
    const locale = useLocale();
    return useQuery({
        /**
         * `observeOnly` reads whatever the cache holds (a settings screen's fetch, a save's
         * `setQueryData`) without ever requesting it: the app-wide money provider starts from the
         * config the layout already fetched on the server, so it never needs its own call.
         */
        enabled: !observeOnly,
        queryKey: KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: AdminGeneralSettings }>("settings/general", { locale, signal }),
        select: (res) => res.data,
        /** Drives the app-wide money config; refetch is unnecessary until a save updates the cache. */
        staleTime: 5 * 60 * 1000,
    });
}

/** Saves a partial General-tab update; refreshes the cached settings on success. */
export function useUpdateGeneralSettings() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: AdminGeneralSettingsUpdate) =>
            apiMutate<{ data: AdminGeneralSettings }>("PATCH", "settings/general", { shop, locale, body }),
        onSuccess: (res) => {
            qc.setQueryData(KEY(locale), res);
        },
    });
}
