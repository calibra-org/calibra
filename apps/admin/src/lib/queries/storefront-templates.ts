"use client";

import type { AdminSchemas } from "@raayti/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { useShopSlug } from "#/lib/shop/shop-context";

/**
 * Online store → Shop template: the templates the shop can render with and the current one
 * (`GET storefront/templates`), and activating another (`PUT storefront/template`). Activating
 * changes whether the shop is composable, so the Composer status is refetched after it.
 */

export type StorefrontTemplates = AdminSchemas["schemas"]["AdminStorefrontTemplates"];
export type StorefrontTemplate = AdminSchemas["schemas"]["AdminStorefrontTemplate"];

const KEY = (locale: string) => ["admin", "storefront", "templates", { locale }] as const;

export function useStorefrontTemplates() {
    const locale = useLocale();
    return useQuery({
        queryKey: KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: StorefrontTemplates }>("storefront/templates", { locale, signal }),
        select: (res) => res.data,
    });
}

export function useActivateStorefrontTemplate() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (templateKey: string) =>
            apiMutate<{ data: StorefrontTemplates }>("PUT", "storefront/template", {
                shop,
                locale,
                body: { template_key: templateKey },
            }),
        onSuccess: async (res) => {
            qc.setQueryData(KEY(locale), res);
            await qc.invalidateQueries({ queryKey: ["admin", "storefront", "templates"], refetchType: "none" });
            await qc.invalidateQueries({ queryKey: ["admin", "composer"] });
        },
    });
}
