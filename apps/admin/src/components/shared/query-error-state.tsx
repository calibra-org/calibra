"use client";

import { useTranslations } from "next-intl";

import { Button } from "#/components/ui/button";
import { cn } from "#/lib/utils";

interface QueryErrorStateProps {
    onRetry: () => void;
    className?: string;
}

/**
 * Retry-able placeholder for a screen whose initial query failed (proxy 5xx, network drop). Uses
 * the shared `Common.errorLoading` / `Common.retry` copy so every settings screen fails the same
 * way instead of leaving its skeleton up forever.
 */
export function QueryErrorState({ onRetry, className }: QueryErrorStateProps) {
    const t = useTranslations("Common");
    return (
        <div
            role="alert"
            className={cn("flex flex-col items-center gap-3 rounded-lg border border-dashed py-12 text-center", className)}
        >
            <p className="text-muted-foreground text-sm">{t("errorLoading")}</p>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                {t("retry")}
            </Button>
        </div>
    );
}
