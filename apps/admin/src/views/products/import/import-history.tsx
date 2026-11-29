"use client";

import { OverlayTarget } from "@calibra/panel-kit";
import { toPersianDigits } from "@calibra/shared/digits";
import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { Badge } from "#/components/ui/badge";
import { Button, IconButton } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { ArrowStart, Download, Eye, History as HistoryIcon, RotateCcw, Spinner } from "#/icons";
import { formatDateTime } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { importErrorReportUrl, listImportHistory, rollbackImport } from "#/lib/imports/api";
import type { ProductImportRow } from "#/lib/imports/types";
import { cn } from "#/lib/utils";

/**
 * Import history page. Lists every CSV import the operator has run (any user — admins can see all
 * imports). Per-row actions: jump back to Step 4 (`/products/import?id=<id>`), download the error
 * report, rollback if still within the 24h window.
 */
export function ImportHistory(): React.JSX.Element {
    const t = useTranslations("ProductsImport.history");
    const locale = useLocale() as Locale;
    const router = useRouter();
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
        <section className="flex flex-col gap-6">
            <header className="flex flex-col gap-3">
                <Button
                    variant="ghost"
                    size="sm"
                    className="w-fit text-muted-foreground"
                    onClick={() => router.push("/products" as never)}
                >
                    <ArrowStart className="size-4" aria-hidden />
                    {t("backToProducts")}
                </Button>
                <div className="flex items-center gap-2">
                    <HistoryIcon className="size-5 text-muted-foreground" aria-hidden />
                    <h1 className="font-semibold text-2xl tracking-tight">{t("title")}</h1>
                </div>
                <p className="text-muted-foreground text-sm">{t("subtitle")}</p>
            </header>

            {loading ? (
                <div className="flex flex-col gap-3">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                </div>
            ) : rows === null || rows.length === 0 ? (
                <div className="rounded-md border border-dashed bg-muted/30 p-12 text-center text-muted-foreground text-sm">
                    {t("empty")}
                </div>
            ) : (
                <>
                    {/** Below `sm` the eight-column table cannot fit, so each import collapses into a stacked card. */}
                    <ul className="flex flex-col divide-y rounded-md border sm:hidden">
                        {rows.map((row) => (
                            <li key={row.id} className="flex flex-col gap-2 p-3">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex min-w-0 flex-col gap-0.5">
                                        <Link
                                            href={`/products/import?id=${row.id}` as never}
                                            className="truncate font-medium text-sm hover:underline"
                                        >
                                            <bdi>{row.original_filename}</bdi>
                                        </Link>
                                        <span className="text-muted-foreground text-xs">
                                            {row.created_at !== null ? formatDateTime(row.created_at, locale) : "—"}
                                        </span>
                                    </div>
                                    <RowActions row={row} onRollback={setConfirming} />
                                </div>
                                <ImportStatus row={row} />
                                <dl className="grid grid-cols-4 gap-2 text-xs">
                                    <CountCell label={t("col.created")} value={fmt(row.created_count)} />
                                    <CountCell label={t("col.updated")} value={fmt(row.updated_count)} />
                                    <CountCell label={t("col.skipped")} value={fmt(row.skipped_count)} />
                                    <CountCell
                                        label={t("col.failed")}
                                        value={fmt(row.failed_count)}
                                        className={row.failed_count > 0 ? "text-destructive" : undefined}
                                    />
                                </dl>
                            </li>
                        ))}
                    </ul>
                    <div className="hidden overflow-x-auto rounded-md border sm:block">
                        <table className="w-full text-sm">
                            <thead className="bg-muted/40 text-muted-foreground">
                                <tr>
                                    <th scope="col" className="px-3 py-2 text-start font-medium">
                                        {t("col.file")}
                                    </th>
                                    <th scope="col" className="px-3 py-2 text-start font-medium">
                                        {t("col.date")}
                                    </th>
                                    <th scope="col" className="px-3 py-2 text-start font-medium">
                                        {t("col.status")}
                                    </th>
                                    <th scope="col" className="px-3 py-2 text-start font-medium">
                                        {t("col.created")}
                                    </th>
                                    <th scope="col" className="px-3 py-2 text-start font-medium">
                                        {t("col.updated")}
                                    </th>
                                    <th scope="col" className="px-3 py-2 text-start font-medium">
                                        {t("col.skipped")}
                                    </th>
                                    <th scope="col" className="px-3 py-2 text-start font-medium">
                                        {t("col.failed")}
                                    </th>
                                    <th scope="col" className="px-3 py-2 text-end font-medium">
                                        {t("col.actions")}
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((row) => (
                                    <tr key={row.id} className="border-t hover:bg-muted/30">
                                        <td className="px-3 py-2 font-medium">
                                            <Link
                                                href={`/products/import?id=${row.id}` as never}
                                                dir="auto"
                                                className="[unicode-bidi:isolate] hover:underline"
                                            >
                                                {row.original_filename}
                                            </Link>
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                                            {row.created_at !== null ? formatDateTime(row.created_at, locale) : "—"}
                                        </td>
                                        <td className="px-3 py-2">
                                            <ImportStatus row={row} />
                                        </td>
                                        <td className="px-3 py-2 tabular-nums">{fmt(row.created_count)}</td>
                                        <td className="px-3 py-2 tabular-nums">{fmt(row.updated_count)}</td>
                                        <td className="px-3 py-2 tabular-nums">{fmt(row.skipped_count)}</td>
                                        <td className={cn("px-3 py-2 tabular-nums", row.failed_count > 0 && "text-destructive")}>
                                            {fmt(row.failed_count)}
                                        </td>
                                        <td className="px-3 py-2">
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
                                    variant="default"
                                    tone="danger"
                                    disabled={rollbackingId !== null}
                                    onClick={() => handleRollback(row)}
                                >
                                    {rollbackingId !== null ? (
                                        <Spinner className="animate-spin" aria-hidden />
                                    ) : (
                                        <RotateCcw aria-hidden />
                                    )}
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
                <Badge variant="secondary" tone="warning">
                    {t(`stalledAt.${row.status as "queued" | "validating" | "running"}`)}
                </Badge>
                <span className="text-muted-foreground text-xs">{t("stalledShort")}</span>
            </div>
        );
    }
    return <Badge variant={statusVariant(row.status)}>{tDone(`headline.${row.status}`)}</Badge>;
}

interface RowActionsProps {
    row: ProductImportRow;
    /** Asks for confirmation; the page's always-mounted dialog performs the rollback. */
    onRollback: (row: ProductImportRow) => void;
}

function RowActions({ row, onRollback }: RowActionsProps) {
    const t = useTranslations("ProductsImport.history");
    return (
        <div className="flex shrink-0 items-center justify-end gap-1">
            <IconButton asChild variant="ghost" aria-label={t("col.view")}>
                <Link href={`/products/import?id=${row.id}` as never}>
                    <Eye className="size-4" aria-hidden />
                </Link>
            </IconButton>
            {row.has_error_report ? (
                <IconButton asChild variant="ghost" aria-label={t("col.download")}>
                    <a href={importErrorReportUrl(row.id)} download>
                        <Download className="size-4" aria-hidden />
                    </a>
                </IconButton>
            ) : null}
            {row.is_rollback_eligible ? (
                <IconButton variant="ghost" aria-label={t("col.rollback")} onClick={() => onRollback(row)}>
                    <RotateCcw className="size-4" aria-hidden />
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

function statusVariant(status: ProductImportRow["status"]): "default" | "secondary" | "destructive" | "outline" {
    if (status === "completed") return "default";
    if (status === "completed_with_errors") return "secondary";
    if (status === "failed" || status === "rolled_back") return "destructive";
    return "outline";
}
