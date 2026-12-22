"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { Button, IconButton } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { Download, X, XCircle } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { OrderExportRow } from "#/lib/order-exports/api";
import { cn } from "#/lib/utils";

export interface OrderExportPillProps {
    row: OrderExportRow;
    canDownload: boolean;
    locale: Locale;
    onDownload: () => void;
    onDismiss: () => void;
}

/**
 * Header pill for a queued (large) orders export: a spinner with live progress while the job runs,
 * then a download button once the file is ready, or an error state if the run failed. Dismissible
 * once finished; the bell notification keeps the download reachable afterwards.
 */
export function OrderExportPill({ row, canDownload, locale, onDownload, onDismiss }: OrderExportPillProps): React.JSX.Element {
    const t = useTranslations("Orders.list");
    const finished = row.status === "completed" || row.status === "failed";
    const percent = row.total_rows > 0 ? Math.min(100, Math.round((row.processed_rows / row.total_rows) * 100)) : null;

    return (
        <output
            aria-live="polite"
            className={cn(
                "flex h-7 items-center gap-2 rounded-md border border-border bg-card ps-2.5 pe-0.5 text-ui",
                row.status === "failed" && "border-danger-border",
            )}
        >
            {row.status === "failed" ? (
                <>
                    <XCircle className="size-4 text-danger" aria-hidden="true" />
                    <span>{t("exportQueuedFailed")}</span>
                </>
            ) : row.status === "completed" ? (
                <>
                    <span className="text-muted-foreground">{t("exportReady", { count: row.processed_rows })}</span>
                    <Button
                        size="sm"
                        variant="outline"
                        className="h-7 rounded-full"
                        onClick={onDownload}
                        disabledReason={canDownload ? undefined : t("exportExpired")}
                    >
                        <Download className="size-3.5" aria-hidden="true" />
                        {t("exportDownload")}
                    </Button>
                </>
            ) : (
                <>
                    <Spinner className="text-muted-foreground" />
                    <span className="tabular-nums">
                        {percent === null ? t("exportQueued") : t("exportProgress", { percent: formatNumber(percent, locale) })}
                    </span>
                    <span className="sr-only">{t("exportNotifyHint")}</span>
                </>
            )}
            {finished ? (
                <IconButton
                    size="xs"
                    variant="ghost"
                    className="rounded-full"
                    aria-label={t("exportDismiss")}
                    onClick={onDismiss}
                >
                    <X />
                </IconButton>
            ) : (
                <span className="w-1.5" aria-hidden="true" />
            )}
        </output>
    );
}
