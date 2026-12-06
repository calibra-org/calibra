"use client";

import type { Locale } from "@raayti/shared/i18n";
import { Languages } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { Button, Anchor } from "#/components/ui/button";
import { getPathname, usePathname } from "#/lib/i18n/navigation";
import { useShopSlugOptional } from "#/lib/shop/shop-context";

/**
 * Two-locale toggle (fa ↔ en). Renders as a plain anchor so the browser does a full navigation —
 * cheaper than a client-side router push and guarantees the `<html lang>` / `dir` attributes flip.
 */
export function LocaleSwitch() {
    const locale = useLocale() as Locale;
    const label = useTranslations("Common")("switchLocale");
    const pathname = usePathname();
    const shop = useShopSlugOptional();
    const nextLocale: Locale = locale === "fa" ? "en" : "fa";

    return (
        <Button
            variant="outline"
            className="px-3"
            render={<Anchor href={getPathname({ href: pathname, locale: nextLocale, shop })} />}
        >
            <Languages className="size-4" aria-hidden="true" />
            <span>{label}</span>
        </Button>
    );
}
