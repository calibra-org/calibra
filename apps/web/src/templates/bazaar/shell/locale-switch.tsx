"use client";

import { Languages } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { useLocaleAlternate } from "#/components/layout/locale-alternate";
import { usePathname, useRouter } from "#/lib/i18n/navigation";

import { buttonClasses } from "../ui/styles";

/**
 * Switch between Persian and English on the same page, keeping the query string. Pages with
 * per-locale slugs register a locale-neutral path (`<LocaleAlternate path="/product/12"/>`), which
 * wins so the other language never lands on a slug that does not exist in it.
 */
export function LocaleSwitch({ className }: { className?: string }) {
    const t = useTranslations("bazaar.shell");
    const locale = useLocale();
    const pathname = usePathname();
    const router = useRouter();
    const alternate = useLocaleAlternate();
    const target = locale === "fa" ? "en" : "fa";
    return (
        <button
            type="button"
            lang={target}
            onClick={() => {
                /** Read at click time: reading the query string while rendering would take the footer out of the cached shell. */
                const qs = window.location.search.replace(/^\?/, "");
                router.replace(alternate ?? `${pathname}${qs ? `?${qs}` : ""}`, { locale: target });
            }}
            className={buttonClasses({ variant: "ghost", size: "sm", className })}
        >
            <Languages aria-hidden="true" className="size-4" />
            {t(target === "en" ? "english" : "persian")}
        </button>
    );
}
