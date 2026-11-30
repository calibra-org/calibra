"use client";

import type { AdminSchemas } from "@calibra/sdk";
import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet } from "#/lib/queries/api-client";

export type AdminBrandingSettings = AdminSchemas["schemas"]["AdminBrandingSettings"];

const KEY = (locale: string) => ["admin", "settings", "branding", { locale }] as const;

/**
 * Reads the shop's published branding (logo, name, palette) through the same-origin admin proxy,
 * read-only: the order print views show the seller block from it. The look is edited in the
 * storefront Composer ("Customize shop"); the old Branding form is gone.
 */
export function useBranding(initialData?: AdminBrandingSettings) {
    const locale = useLocale();
    return useQuery({
        queryKey: KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: AdminBrandingSettings }>("settings/branding", { locale, signal }),
        select: (res) => res.data,
        ...(initialData ? { initialData: { data: initialData } } : {}),
        staleTime: 5 * 60 * 1000,
    });
}
