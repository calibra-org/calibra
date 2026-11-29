"use client";

import { cn } from "@calibra/shared";
import { Languages, Monitor, Moon, Sun } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { useLocaleAlternate } from "#/components/layout/locale-alternate";
import { usePathname, useRouter } from "#/lib/i18n/navigation";

export type ThemeChoice = "light" | "dark" | "system";

const ORDER: ThemeChoice[] = ["system", "light", "dark"];

/** Cycles system → light → dark; persists in a cookie the root layout reads, so there's no flash on reload. */
export function ThemeToggle({ initial, className }: { initial: ThemeChoice; className?: string }) {
    const t = useTranslations("common");
    const [theme, setTheme] = useState<ThemeChoice>(initial);
    const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]!;
    const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
    const label = theme === "dark" ? t("themeDark") : theme === "light" ? t("themeLight") : t("themeSystem");
    return (
        <button
            type="button"
            onClick={() => {
                setTheme(next);
                document.documentElement.dataset.theme = next;
                document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`;
            }}
            className={cn("grid size-10 place-items-center rounded-lg text-foreground transition hover:bg-muted", className)}
            aria-label={`${t("theme")}: ${label}`}
            title={`${t("theme")}: ${label}`}
        >
            <Icon aria-hidden="true" className="size-5" />
        </button>
    );
}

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
