"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Spinner } from "#/components/ui/spinner";
import { AlertTriangle, Check, CloudOff, RefreshCw } from "#/icons";
import { formatRelativeTime } from "#/lib/format";
import { SAVED_LABEL_REFRESH_MS, type SaveState } from "#/lib/posts/save-state";
import { cn } from "#/lib/utils";

/** Re-renders every {@link SAVED_LABEL_REFRESH_MS} while `active`, so «۲ دقیقه پیش» keeps up. */
function useTick(active: boolean): number {
    const [tick, setTick] = useState(0);
    useEffect(() => {
        if (!active) return;
        const timer = window.setInterval(() => setTick((value) => value + 1), SAVED_LABEL_REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [active]);
    return tick;
}

/**
 * The header's autosave pill (blog spec §5.3): «ذخیره‌شده», «تغییرات ذخیره‌نشده», «در حال ذخیره…»,
 * «ذخیره شد · ۲ دقیقه پیش», offline, conflict and the failed state with «تلاش دوباره». Only the
 * states that need the operator (failed, offline, conflict) are announced to screen readers: the
 * routine dirty → saving → saved cycle runs every pause in the typing and would talk over it. The
 * colour always comes with an icon and words.
 */
export function SaveStatePill({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
    const t = useTranslations("PostEditor.save");
    const locale = useLocale() as Locale;
    useTick(state.status === "saved" && state.savedAt !== null);
    const { status } = state;

    const label = (() => {
        if (status === "saved" && state.savedAt !== null) {
            return t("savedAgo", { when: formatRelativeTime(state.savedAt, locale) });
        }
        return t(status);
    })();
    const warn = status === "error" || status === "conflict" || status === "offline";

    return (
        <>
            <output aria-live="polite" className="sr-only" data-testid="post-save-announcement">
                {warn ? label : null}
            </output>
            <span
                data-testid="post-save-state"
                data-state={status}
                className={cn(
                    "inline-flex h-7 max-w-[22rem] items-center gap-1.5 truncate rounded-md px-2 text-meta",
                    warn ? "bg-warning-subtle text-warning" : "text-muted-foreground",
                )}
            >
                {status === "saving" ? <Spinner className="size-3" /> : null}
                {status === "saved" || status === "idle" ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                {status === "dirty" ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-changed" /> : null}
                {status === "offline" ? <CloudOff className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                {status === "error" || status === "conflict" ? (
                    <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                ) : null}
                <span className="truncate">{label}</span>
                {status === "error" ? (
                    <button
                        type="button"
                        onClick={onRetry}
                        className="inline-flex items-center gap-1 font-medium text-link hover:underline"
                        data-testid="post-save-retry"
                    >
                        <RefreshCw className="size-3" aria-hidden="true" />
                        {t("retry")}
                    </button>
                ) : null}
            </span>
        </>
    );
}
