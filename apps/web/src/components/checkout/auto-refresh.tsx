"use client";

import { useTranslations } from "next-intl";

import { Spinner } from "#/components/ui/button";
import { useAutoRefresh } from "#/lib/client/use-auto-refresh";

/**
 * Re-renders the page from the server every `seconds`, up to `times` times — the "confirming your
 * payment" page checks the order's status on its own, so the shopper doesn't have to keep pressing
 * "check again" while the bank settles.
 */
export function AutoRefresh({ seconds, times }: { seconds: number; times: number }) {
    const t = useTranslations("result");
    const checking = useAutoRefresh(seconds, times);
    if (!checking) return null;
    return (
        <output className="mt-4 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            {t("autoChecking")}
        </output>
    );
}
