"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "#/components/ui/button";
import { Languages } from "#/icons";
import { getPathname, usePathname } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

/**
 * Two-locale toggle (fa ↔ en). Renders as a plain anchor so the browser does a full navigation —
 * cheaper than a client-side router push and guarantees the `<html lang>` / `dir` attributes flip.
 */
/** The href that reloads the current route in the other locale, plus the switch's label. */
export function useLocaleSwitch(): { href: string; label: string } {
    const locale = useLocale() as Locale;
    const label = useTranslations("Common")("switchLocale");
    const pathname = usePathname();
    const nextLocale: Locale = locale === "fa" ? "en" : "fa";
    return { href: getPathname({ href: pathname, locale: nextLocale }), label };
}

export function LocaleSwitch({ className }: { className?: string }) {
    const { href, label } = useLocaleSwitch();

    return (
        <Button asChild variant="outline" className={cn("px-3", className)}>
            <a href={href}>
                <Languages className="size-4" aria-hidden="true" />
                <span>{label}</span>
            </a>
        </Button>
    );
}
