"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { platformGet } from "#/lib/api-client";
import type { StorefrontTemplate } from "#/lib/types";

import type { Envelope } from "./tenants";

/**
 * The storefront templates this deployment serves, in display order and in the console's locale
 * (the new-shop form and Edit shop's template select). `is_default` marks the one new shops get.
 */
export function useStorefrontTemplates() {
    const locale = useLocale();
    return useQuery({
        queryKey: ["templates", { locale }],
        queryFn: () => platformGet<Envelope<StorefrontTemplate[]>>("templates", { locale }).then((r) => r.data),
        staleTime: 10 * 60 * 1000,
    });
}

/** Select options for the templates, keeping a current key the registry no longer lists selectable. */
export function templateOptions(
    templates: StorefrontTemplate[] | undefined,
    current?: string,
): { value: string; label: string }[] {
    const options = (templates ?? []).map((template) => ({ value: template.key, label: template.name }));
    if (current && !options.some((option) => option.value === current)) options.push({ value: current, label: current });
    return options;
}
