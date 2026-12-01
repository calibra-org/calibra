"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { DataTable } from "#/components/DataTable";
import { Button } from "#/components/ui/button";
import { CardContent, CardHeader, CardRoot, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { Download } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import type { ReportErrorProps } from "../lib/report-query-error";

import { ReportErrorState } from "./report-error";

export interface TableColumn<T> {
    id: string;
    header: ReactNode;
    cell: (row: T, index: number) => ReactNode;
    className?: string;
}

interface PaginationMeta {
    page: number;
    limit: number;
    total: number;
    lastPage: number;
}

interface ReportTableCardProps<T> extends ReportErrorProps {
    /** The card title. Leave it out when it would only repeat the page title (Stock); pass a `toolbar` instead. */
    title?: string;
    /** Controls rendered at the header's inline start in place of a title (filters, search). */
    toolbar?: ReactNode;
    columns: TableColumn<T>[];
    rows: T[];
    meta?: PaginationMeta;
    getRowKey?: (row: T, index: number) => string | number;
    isLoading?: boolean;
    /** The rows belong to the previous page / range while the next one loads (`isPlaceholderData`). */
    isRefetching?: boolean;
    onPageChange?: (page: number) => void;
    onExport?: () => void;
    /** Footer row rendered under the table (e.g. window totals). */
    footer?: ReactNode;
    /** Extra header controls (e.g. a search field), rendered beside the export action. */
    actions?: ReactNode;
}

/**
 * Card wrapper around {@link DataTable} for report tables: titled header with a CSV export action,
 * per-load skeleton, a totals footer slot, and prev/next pagination driven by the response meta. A
 * failed load renders an error with Retry in place of the table, never the "no data" empty state.
 */
export function ReportTableCard<T>({
    title,
    toolbar,
    columns,
    rows,
    meta,
    getRowKey,
    isLoading = false,
    isRefetching = false,
    onPageChange,
    onExport,
    footer,
    actions,
    isError = false,
    onRetry,
    isRetrying,
}: ReportTableCardProps<T>) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const page = meta?.page ?? 1;
    const lastPage = meta?.lastPage ?? 1;

    return (
        <CardRoot>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                {title !== undefined ? <CardTitle>{title}</CardTitle> : null}
                {toolbar}
                <div className="ms-auto flex items-center gap-2">
                    {actions}
                    {onExport !== undefined && (
                        <Button variant="outline" size="sm" onClick={onExport}>
                            <Download aria-hidden="true" />
                            {t("export")}
                        </Button>
                    )}
                </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
                {isLoading ? (
                    <Skeleton className="h-64 w-full rounded-md" />
                ) : isError ? (
                    <ReportErrorState onRetry={onRetry} isRetrying={isRetrying} className="h-64" />
                ) : (
                    <>
                        <DataTable<T>
                            columns={columns}
                            rows={rows}
                            getRowKey={getRowKey}
                            emptyState={t("empty")}
                            isRefetching={isRefetching}
                            page={meta}
                        />
                        {footer}
                        {meta !== undefined && meta.total > 0 && (
                            <div className="flex items-center justify-between text-muted-foreground text-meta">
                                <span>
                                    {t("pageOf", { page: formatNumber(page, locale), total: formatNumber(lastPage, locale) })} ·{" "}
                                    {t("rowsTotal", { total: formatNumber(meta.total, locale) })}
                                </span>
                                <div className="flex items-center gap-1">
                                    <Button
                                        variant="ghost"
                                        size="xs"
                                        disabled={page <= 1}
                                        onClick={() => onPageChange?.(page - 1)}
                                    >
                                        {t("prev")}
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="xs"
                                        disabled={page >= lastPage}
                                        onClick={() => onPageChange?.(page + 1)}
                                    >
                                        {t("next")}
                                    </Button>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </CardContent>
        </CardRoot>
    );
}

/**
 * SKU cell shared by the report tables. The monospace face sits on the LTR isolate inside the cell,
 * never on the column, so the Persian header keeps its shaping.
 */
export function SkuCell({ sku }: { sku: string | null | undefined }) {
    if (!sku) return <span className="text-muted-foreground">—</span>;
    return (
        <bdi dir="ltr" className="whitespace-nowrap font-mono text-muted-foreground text-meta">
            {sku}
        </bdi>
    );
}

/** A muted totals strip rendered beneath a report table's body. */
export function TableTotalsFooter({ children }: { children: ReactNode }) {
    return (
        <div
            className={cn(
                "flex flex-wrap items-center gap-x-6 gap-y-1 rounded-md bg-muted/50 px-4 py-2 text-meta text-muted-foreground tabular-nums",
            )}
        >
            {children}
        </div>
    );
}
