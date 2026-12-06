"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";

export type AdminDateTimeSettings = AdminSchemas["schemas"]["AdminDateTimeSettings"];
export type AdminDateTimeSettingsUpdate = AdminSchemas["schemas"]["AdminDateTimeSettingsUpdate"];

const KEY = (locale: string) => ["admin", "settings", "datetime", { locale }] as const;

/** Reads the Date & Time-tab formats + preset lists through the same-origin admin proxy. */
export function useDateTimeSettings({ observeOnly = false }: { observeOnly?: boolean } = {}) {
    const locale = useLocale();
    return useQuery({
        /**
         * `observeOnly` reads whatever the cache holds (a settings screen's fetch, a save's
         * `setQueryData`) without ever requesting it: the app-wide date/time provider starts from the
         * config the layout already fetched on the server, so it never needs its own call.
         */
        enabled: !observeOnly,
        queryKey: KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: AdminDateTimeSettings }>("settings/datetime", { locale, signal }),
        select: (res) => res.data,
        /** Drives the app-wide date/time config; refetch is unnecessary until a save updates the cache. */
        staleTime: 5 * 60 * 1000,
    });
}

/** Saves a partial Date & Time-tab update; refreshes the cached settings on success. */
export function useUpdateDateTimeSettings() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: AdminDateTimeSettingsUpdate) =>
            apiMutate<{ data: AdminDateTimeSettings }>("PATCH", "settings/datetime", { shop, locale, body }),
        onSuccess: (res) => {
            qc.setQueryData(KEY(locale), res);
        },
    });
}
