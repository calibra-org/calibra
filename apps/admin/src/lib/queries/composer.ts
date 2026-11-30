"use client";

import type { AdminSchemas } from "@calibra/sdk";
import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet } from "#/lib/queries/api-client";

/**
 * The storefront Composer from the admin side: what is live on the shop (the Design page and the
 * dashboard card). Editing itself happens on the shop; the admin only opens it
 * (`/api/composer/launch`), and any owner of the shop may.
 */

export type ComposerStatus = AdminSchemas["schemas"]["ComposerStatus"];

const STATUS_KEY = (locale: string) => ["admin", "composer", "status", { locale }] as const;

/** The published design (version, when, by whom) and unpublished changes. */
export function useComposerStatus() {
    const locale = useLocale();
    return useQuery({
        queryKey: STATUS_KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: ComposerStatus }>("composer/status", { locale, signal }),
        select: (res) => res.data,
    });
}
