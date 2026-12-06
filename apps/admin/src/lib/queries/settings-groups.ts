"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";

export type AdminSettingsGroup = AdminSchemas["schemas"]["AdminSettingsGroup"];
export type AdminSettingsGroupValues = AdminSchemas["schemas"]["AdminSettingsGroupValues"];

/** Registry-driven groups served by `GET/PATCH /admin/settings/:group`. */
export type SettingsGroupKey = AdminSettingsGroup["group"];

const KEY = (locale: string, group: SettingsGroupKey) => ["admin", "settings", "group", group, { locale }] as const;

/** Reads one registry-driven settings group through the same-origin admin proxy. */
export function useSettingsGroup(group: SettingsGroupKey) {
    const locale = useLocale();
    return useQuery({
        queryKey: KEY(locale, group),
        queryFn: ({ signal }) => apiGet<{ data: AdminSettingsGroup }>(`settings/${group}`, { locale, signal }),
        select: (res) => res.data,
    });
}

/** Saves changed keys of a group (the server no-ops unchanged ones) and refreshes the cache. */
export function useUpdateSettingsGroup(group: SettingsGroupKey) {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (values: AdminSettingsGroupValues) =>
            apiMutate<{ data: AdminSettingsGroup }>("PATCH", `settings/${group}`, { shop, locale, body: { values } }),
        onSuccess: (res) => {
            qc.setQueryData(KEY(locale, group), res);
        },
    });
}
