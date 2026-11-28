"use client";

import { useTranslations } from "next-intl";
import type { CSSProperties } from "react";

import { Button } from "#/components/ui/button";
import { AlertTriangle, Spinner } from "#/icons";
import { cn } from "#/lib/utils";

import type { ReportErrorProps } from "../lib/report-query-error";

/**
 * Inline failed-load state for a report tile row, chart, table or leaderboard: a warning, the shared
 * `Common.errorLoading` copy, and a Retry button. Rendered in place of the widget body so a failed
 * request never reads as "zero sales".
 */
export function ReportErrorState({
    onRetry,
    isRetrying = false,
    className,
    style,
}: Omit<ReportErrorProps, "isError"> & { className?: string; style?: CSSProperties }) {
    const t = useTranslations("Common");
    return (
        <div
            role="alert"
            className={cn("flex flex-col items-center justify-center gap-2 p-4 text-center text-sm", className)}
            style={style}
        >
            <div className="flex items-center gap-2 text-muted-foreground">
                <AlertTriangle className="size-4 shrink-0 text-danger" aria-hidden="true" />
                <span>{t("errorLoading")}</span>
            </div>
            {onRetry !== undefined && (
                <Button type="button" variant="outline" size="sm" onClick={onRetry} disabled={isRetrying}>
                    {isRetrying && <Spinner className="size-3.5 animate-spin" aria-hidden="true" />}
                    {t("retry")}
                </Button>
            )}
        </div>
    );
}
