"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button } from "#/components/ui/button";
import { Kbd } from "#/components/ui/kbd";
import { Maximize2, Minimize2, Target } from "#/icons";
import { formatNumber } from "#/lib/format";

/** True while the browser shows the page fullscreen (the bar's «تمام‌صفحه» or the browser's own F11 path). */
function useDocumentFullscreen(): boolean {
    const [on, setOn] = useState(false);
    useEffect(() => {
        const sync = () => setOn(Boolean(document.fullscreenElement));
        sync();
        document.addEventListener("fullscreenchange", sync);
        return () => document.removeEventListener("fullscreenchange", sync);
    }, []);
    return on;
}

/**
 * Focus mode's own bar, in place of the formatting toolbar at the top of the document pane: it says
 * the mode is on and what it does (only the block being written stays dark, the settings stepped
 * aside), counts the words written since it was turned on, offers the whole screen, and gives the
 * one obvious way out («خروج», or Esc).
 */
export function FocusBar({ sessionWords, onExit }: { sessionWords: number; onExit: () => void }) {
    const t = useTranslations("PostEditor.focus");
    const locale = useLocale() as Locale;
    const fullscreen = useDocumentFullscreen();
    const canFullscreen = typeof document !== "undefined" && document.fullscreenEnabled;

    return (
        <section
            aria-label={t("title")}
            data-testid="post-focus-bar"
            className="sticky top-(--record-header-height) z-10 flex min-h-11 shrink-0 items-center gap-3 border-sidebar-border border-b bg-background ps-12 pe-4 md:px-14 xl:top-0"
        >
            <span className="flex min-w-0 items-center gap-2">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-selected text-link">
                    <Target className="size-3.5" aria-hidden="true" />
                </span>
                <span className="shrink-0 font-medium text-foreground text-ui">{t("title")}</span>
                <span className="hidden min-w-0 truncate text-meta text-muted-foreground lg:inline">{t("body")}</span>
            </span>
            <span className="ms-auto flex shrink-0 items-center gap-2">
                {sessionWords > 0 ? (
                    <span
                        className="hidden text-meta text-muted-foreground tabular-nums sm:inline"
                        data-testid="post-focus-session"
                    >
                        {t("session", { count: formatNumber(sessionWords, locale) })}
                    </span>
                ) : null}
                {canFullscreen ? (
                    <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                            if (fullscreen) void document.exitFullscreen();
                            else void document.documentElement.requestFullscreen();
                        }}
                    >
                        {fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                        <span className="max-sm:sr-only">{fullscreen ? t("exitFullscreen") : t("fullscreen")}</span>
                    </Button>
                ) : null}
                <Button type="button" variant="secondary" size="xs" onClick={onExit} data-testid="post-focus-exit">
                    {t("exit")}
                    <Kbd keys="Escape" size="sm" className="max-sm:hidden" />
                </Button>
            </span>
        </section>
    );
}
