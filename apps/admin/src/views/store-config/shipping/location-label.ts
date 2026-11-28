"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale } from "next-intl";

import type { AdminShippingZoneLocation } from "#/lib/queries/shipping";

/** Country / province reference lists (from the General settings options) used to label locations. */
export interface LocationOptions {
    countries: Array<{ code: string; name: { fa: string; en: string }; enabled?: boolean }>;
    provinces: Array<{ code: string; name: { fa: string; en: string } }>;
}

/**
 * Returns a labeller that renders a zone location in the active locale: country and province codes
 * resolve to their names, postcodes render verbatim. Unknown codes fall back to the raw code.
 */
export function useLocationLabel(options: LocationOptions) {
    const locale = useLocale() as Locale;
    return (location: Pick<AdminShippingZoneLocation, "type" | "code">): string => {
        if (location.type === "country") {
            return options.countries.find((c) => c.code === location.code)?.name[locale] ?? location.code;
        }
        if (location.type === "state") {
            return options.provinces.find((p) => p.code === location.code)?.name[locale] ?? location.code;
        }
        return location.code;
    };
}
