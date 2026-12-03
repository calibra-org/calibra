"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { PageHeader } from "#/components/PageHeader";
import type { StatusTone } from "#/components/StatusBadge";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { DataGridCellDate, DataGridCellEntity, DataGridCellStatus, TypeCircle } from "#/components/ui/data-grid/cells";
import { HEAD_ROW_CLASS } from "#/components/ui/data-grid/sticky-columns";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Spinner } from "#/components/ui/spinner";
import { Download, Eye, RotateCcw } from "#/icons";
import { formatDateTime, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { importErrorReportUrl, listImportHistory, rollbackImport } from "#/lib/imports/api";
import type { ProductImportRow } from "#/lib/imports/types";
import { cn } from "#/lib/utils";

import { PRODUCT_FILE_INDICATOR } from "./file-indicator";

/**
 * Import history page. Lists every CSV import the operator has run (any user — admins can see all
 * imports). Per-row actions: jump back to Step 4 (`/products/import?id=<id>`), download the error
 * report, rollback if still within the 24h window.
 */
export function ImportHistory(): React.JSX.Element {
    const t = useTranslations("ProductsImport.history");
    const locale = useLocale() as Locale;
    const fmt = useCallback((n: number) => (locale === "fa" ? toPersianDigits(n) : String(n)), [locale]);

    const [rows, setRows] = useState<ProductImportRow[] | null>(null);
    const [loading, setLoading] = useState(true);
    const [rollbackingId, setRollbackingId] = useState<number | null>(null);
    const [confirming, setConfirming] = useState<ProductImportRow | null>(null);
    const tRollback = useTranslations("ProductsImport.done.rollback");

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const response = await listImportHistory(locale, { limit: 50 });
            setRows(response.data);
        } finally {
            setLoading(false);
        }
    }, [locale]);

    useEffect(() => {
        void load();
    }, [load]);

    const handleRollback = useCallback(
        async (row: ProductImportRow) => {
            setRollbackingId(row.id);
            try {
                await rollbackImport(row.id, locale);
                setConfirming(null);
                await load();
            } finally {
                setRollbackingId(null);
            }
        },
        [load, locale],
    );

    return (
        <section className="flex flex-col gap-4">
            <PageHeader title={t("title")} subtitle={t("subtitle")} back={{ href: "/products", label: t("backToProducts") }} />

            {loading ? (
                <div className="flex flex-col gap-3">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                </div>
            ) : rows === null || rows.length === 0 ? (
                <EmptyState
                    size="page"
                    illustration="files"
                    title={t("empty")}
                    description={t("emptyDescription")}
                    action={{ label: t("emptyCta"), href: "/products/import" }}
                    className="rounded-lg border border-border bg-card"
                />
            ) : (
                <>
                    {/** Below `sm` the eight-column table cannot fit, so each import collapses into a stacked card. */}
                    <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card sm:hidden">
                        {rows.map((row) => (
                            <li key={row.id} className="flex flex-col gap-2 p-3">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex min-w-0 flex-col gap-0.5">
                                        <Link
                                            href={`/products/import?id=${row.id}` as never}
                                            className="truncate font-medium text-ui hover:underline"
                                        >
                                            <bdi>{row.original_filename}</bdi>
                                        </Link>
                                        <span className="text-muted-foreground text-meta">
                                            {row.created_at !== null ? formatDateTime(row.created_at, locale) : "—"}
                                        </span>
                                    </div>
                                    <RowActions row={row} onRollback={setConfirming} />
                                </div>
                                <ImportStatus row={row} />
                                <dl className="grid grid-cols-4 gap-2 text-meta">
                                    <CountCell label={t("col.created")} value={fmt(row.created_count)} />
                                    <CountCell label={t("col.updated")} value={fmt(row.updated_count)} />
                                    <CountCell label={t("col.skipped")} value={fmt(row.skipped_count)} />
                                    <CountCell
                                        label={t("col.failed")}
                                        value={fmt(row.failed_count)}
                                        className={row.failed_count > 0 ? "text-danger" : undefined}
                                    />
                                </dl>
                            </li>
                        ))}
                    </ul>
                    <div className="hidden overflow-x-auto rounded-lg border border-border bg-card sm:block">
                        <table className="w-full text-ui">
                            <thead className="text-meta text-faint">
                                <tr className={HEAD_ROW_CLASS}>
                                    <th scope="col" className="px-3 text-start font-medium first:ps-4">
                                        {t("col.file")}
                                    </th>
                                    <th scope="col" className="px-3 text-start font-medium first:ps-4">
                                        {t("col.date")}
                                    </th>
                                    <th scope="col" className="px-3 text-start font-medium first:ps-4">
                                        {t("col.status")}
                                    </th>
                                    <th scope="col" className="px-3 text-start font-medium first:ps-4">
                                        {t("col.result")}
                                    </th>
                                    <th scope="col" className="px-3 pe-4 text-end font-medium">
                                        {t("col.actions")}
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((row) => (
                                    <tr
                                        key={row.id}
                                        className="h-14 border-border-subtle border-b transition-colors duration-150 last:border-b-0 hover:bg-accent hover:duration-0 [&>td>*]:align-middle"
                                    >
                                        <td className="max-w-72 ps-4 pe-3">
                                            <DataGridCellEntity
                                                media={<TypeCircle indicator={PRODUCT_FILE_INDICATOR.csv} size="md" />}
                                                name={row.original_filename}
                                                href={`/products/import?id=${row.id}`}
                                            />
                                        </td>
                                        <td className="whitespace-nowrap px-3">
                                            <DataGridCellDate value={row.created_at} locale={locale} withTime />
                                        </td>
                                        <td className="px-3">
                                            <ImportStatus row={row} />
                                        </td>
                                        <td className="px-3">
                                            <ImportCounts row={row} />
                                        </td>
                                        <td className="ps-3 pe-4">
                                            <RowActions row={row} onRollback={setConfirming} />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}

            <OverlayTarget target={confirming}>
                {(row, { open }) => (
                    <AlertDialog open={open} onOpenChange={(next) => !next && setConfirming(null)}>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>{tRollback("confirmTitle")}</AlertDialogTitle>
                                <AlertDialogDescription>
                                    {tRollback("confirmDescription", {
                                        created: fmt(row.created_count),
                                        updated: fmt(row.updated_count),
                                    })}
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <Button variant="ghost" onClick={() => setConfirming(null)}>
                                    {tRollback("keep")}
                                </Button>
                                <Button
                                    variant="outline"
                                    tone="danger"
                                    disabled={rollbackingId !== null}
                                    onClick={() => handleRollback(row)}
                                >
                                    {rollbackingId !== null ? <Spinner /> : <RotateCcw aria-hidden />}
                                    {tRollback("cta")}
                                </Button>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                )}
            </OverlayTarget>
        </section>
    );
}

/**
 * Status cell. A stalled in-flight import shows ONE warning badge naming the stage it stopped in
 * (instead of an "in progress" badge stacked beside a red "stalled" one), plus a visible hint
 * telling the operator to open it.
 */
function ImportStatus({ row }: { row: ProductImportRow }) {
    const t = useTranslations("ProductsImport.history");
    const tDone = useTranslations("ProductsImport.done");
    if (isStalled(row)) {
        return (
            <div className="flex flex-col items-start gap-1">
                <DataGridCellStatus tone="warning">
                    {t(`stalledAt.${row.status as "queued" | "validating" | "running"}`)}
                </DataGridCellStatus>
                <span className="text-muted-foreground text-meta">{t("stalledShort")}</span>
            </div>
        );
    }
    return <DataGridCellStatus tone={statusTone(row.status)}>{tDone(`headline.${row.status}`)}</DataGridCellStatus>;
}

/**
 * The import's outcome in one cell: «۱۲۰ جدید · ۸ به‌روز · ۲ خطا», listing only the non-zero parts.
 * Only the failed part is toned, and only when there is one (the row's attention accent).
 */
function ImportCounts({ row }: { row: ProductImportRow }) {
    const t = useTranslations("ProductsImport.history.parts");
    const locale = useLocale() as Locale;
    const parts = (
        [
            ["created", row.created_count],
            ["updated", row.updated_count],
            ["skipped", row.skipped_count],
            ["failed", row.failed_count],
        ] as const
    ).filter(([, n]) => n > 0);
    if (parts.length === 0) return <span className="text-muted-foreground tabular-nums">{formatNumber(0, locale)}</span>;
    return (
        <span className="block truncate text-foreground tabular-nums">
            {parts.map(([key, n], index) => (
                <span key={key}>
                    {index > 0 ? <span className="text-muted-foreground"> · </span> : null}
                    <span className={key === "failed" ? "font-medium text-danger" : undefined}>
                        {t(key, { n: formatNumber(n, locale) })}
                    </span>
                </span>
            ))}
        </span>
    );
}

interface RowActionsProps {
    row: ProductImportRow;
    /** Asks for confirmation; the page's always-mounted dialog performs the rollback. */
    onRollback: (row: ProductImportRow) => void;
}

function RowActions({ row, onRollback }: RowActionsProps) {
    const t = useTranslations("ProductsImport.history");
    return (
        <div className="flex shrink-0 items-center justify-end gap-0.5">
            <IconButton asChild size="xs" aria-label={t("col.view")}>
                <Link href={`/products/import?id=${row.id}` as never}>
                    <Eye aria-hidden />
                </Link>
            </IconButton>
            {row.has_error_report ? (
                <IconButton asChild size="xs" aria-label={t("col.download")}>
                    <a href={importErrorReportUrl(row.id)} download>
                        <Download aria-hidden />
                    </a>
                </IconButton>
            ) : null}
            {row.is_rollback_eligible ? (
                <IconButton size="xs" tone="danger" aria-label={t("col.rollback")} onClick={() => onRollback(row)}>
                    <RotateCcw aria-hidden />
                </IconButton>
            ) : null}
        </div>
    );
}

function CountCell({ label, value, className }: { label: string; value: string; className?: string }) {
    return (
        <div className="flex flex-col gap-0.5">
            <dt className="truncate text-muted-foreground">{label}</dt>
            <dd className={cn("font-medium tabular-nums", className)}>{value}</dd>
        </div>
    );
}

/** An in-flight job that has not progressed for this long is flagged as stalled. */
const STALL_AFTER_MS = 15 * 60 * 1000;
const IN_FLIGHT: ReadonlySet<ProductImportRow["status"]> = new Set(["queued", "validating", "running"]);

/** `true` when a queued / validating / running import is older than {@link STALL_AFTER_MS}. */
function isStalled(row: ProductImportRow): boolean {
    if (!IN_FLIGHT.has(row.status) || row.created_at === null) return false;
    return Date.now() - new Date(row.created_at).getTime() > STALL_AFTER_MS;
}

/** One status, one tone (spec §6.7): a dot pill, never a filled badge. */
function statusTone(status: ProductImportRow["status"]): StatusTone {
    if (status === "completed") return "success";
    if (status === "completed_with_errors") return "warning";
    if (status === "failed") return "danger";
    if (status === "rolled_back") return "neutral";
    return "info";
}
