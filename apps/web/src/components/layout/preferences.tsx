"use client";

import { cn } from "@calibra/shared";
import { Languages } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";

import { useLocaleAlternate } from "#/components/layout/locale-alternate";
import { usePathname, useRouter } from "#/lib/i18n/navigation";

/** Switches between Persian and English on the same page, keeping the query string. */
export function LocaleSwitch({ className }: { className?: string }) {
    const t = useTranslations("common");
    const locale = useLocale();
    const pathname = usePathname();
    const search = useSearchParams();
    const router = useRouter();
    const alternate = useLocaleAlternate();
    const target = locale === "fa" ? "en" : "fa";
    const qs = search.toString();
    return (
        <button
            type="button"
            onClick={() => router.replace(alternate ?? `${pathname}${qs ? `?${qs}` : ""}`, { locale: target })}
            className={cn(
                "flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-foreground transition hover:bg-muted",
                className,
            )}
            aria-label={t("language")}
            lang={target}
        >
            <Languages aria-hidden="true" className="size-5" />
            <span className="text-xs tracking-wide">{target === "en" ? "EN" : "فا"}</span>
        </button>
    );
}
