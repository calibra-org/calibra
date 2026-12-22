"use client";

import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { Badge } from "#/components/ui/badge";
import { Button, Anchor } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Skeleton } from "#/components/ui/skeleton";
import { Spinner } from "#/components/ui/spinner";
import {
    CheckCircle2,
    CircleSlash,
    Download,
    History,
    PackagePlus,
    RefreshCw,
    RotateCcw,
    TriangleAlert,
    Undo2,
    Upload,
    XCircle,
} from "#/icons";
import { formatDateTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { importErrorReportUrl, listImportErrors, retryFailedImport, retryImportRow, rollbackImport } from "#/lib/imports/api";
import type { ProductImportErrorRow, ProductImportRow } from "#/lib/imports/types";
import { routes } from "#/lib/routes";
import { useShopSlug } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";
import { ReportProblemButton } from "#/views/support/report-problem-button";

import { OutcomeMeta, OutcomeRow } from "./outcome-row";

export interface StepDoneProps {
    importRow: ProductImportRow;
    onAnother: () => void;
    onBackToList: () => void;
}

const FIRST_ERRORS_PAGE_SIZE = 50;

/**
 * Step 4 — final summary card + collapsible error panel with editable retry rows + undo banner.
 *
 * The undo banner is hidden when the import is older than 24h or has already been rolled back;
 * the row's `is_rollback_eligible` flag computed by the transformer drives the call.
 */
export function StepDone({ importRow, onAnother, onBackToList }: StepDoneProps): React.JSX.Element {
    const t = useTranslations("ProductsImport.done");
    const locale = useLocale();
    const shop = useShopSlug();
    const fmt = useCallback((n: number) => (locale === "fa" ? toPersianDigits(n) : String(n)), [locale]);

    const [row, setRow] = useState<ProductImportRow>(importRow);
    const [errors, setErrors] = useState<ProductImportErrorRow[]>([]);
    const [errorsLoaded, setErrorsLoaded] = useState(false);
    const [edits, setEdits] = useState<Record<number, string>>({});
    const [rollbackPending, setRollbackPending] = useState(false);
    const [rollbackError, setRollbackError] = useState<string | null>(null);
    const [retryAllPending, setRetryAllPending] = useState(false);
    const [confirmRollback, setConfirmRollback] = useState(false);
    const [retryErrors, setRetryErrors] = useState<Record<number, string>>({});

    useEffect(() => {
        let cancelled = false;
        if (row.failed_count + row.skipped_count === 0) {
            setErrorsLoaded(true);
            return;
        }
        listImportErrors(row.id, locale, { limit: FIRST_ERRORS_PAGE_SIZE })
            .then((response) => {
                if (cancelled) return;
                setErrors(response.data);
                const initialEdits: Record<number, string> = {};
                for (const err of response.data) initialEdits[err.id] = err.original_value ?? "";
                setEdits(initialEdits);
            })
            .finally(() => {
                if (!cancelled) setErrorsLoaded(true);
            });
        return () => {
            cancelled = true;
        };
    }, [locale, row.failed_count, row.id, row.skipped_count]);

    const handleRollback = useCallback(async () => {
        setRollbackError(null);
        setRollbackPending(true);
        try {
            const response = await rollbackImport(row.id, locale, shop);
            setRow(response.data);
            setConfirmRollback(false);
        } catch (err) {
            setRollbackError(err instanceof Error ? err.message : t("rollbackFailed"));
        } finally {
            setRollbackPending(false);
        }
    }, [locale, shop, row.id, t]);

    const handleRetryRow = useCallback(
        async (errorRow: ProductImportErrorRow) => {
            const value = edits[errorRow.id] ?? errorRow.original_value ?? "";
            try {
                const response = await retryImportRow(
                    row.id,
                    { error_id: errorRow.id, value: value === "" ? null : value },
                    locale,
                    shop,
                );
                setErrors((current) => current.map((e) => (e.id === errorRow.id ? response.data : e)));
                setRetryErrors((current) => {
                    const next = { ...current };
                    delete next[errorRow.id];
                    return next;
                });
            } catch (err) {
                setRetryErrors((current) => ({
                    ...current,
                    [errorRow.id]: err instanceof Error ? err.message : t("errors.retryFailed"),
                }));
            }
        },
        [edits, locale, row.id, shop, t],
    );

    const handleRetryAll = useCallback(async () => {
        setRetryAllPending(true);
        try {
            await retryFailedImport(
                row.id,
                {
                    edits: errors.map((e) => ({
                        error_id: e.id,
                        value: (edits[e.id] ?? e.original_value ?? "") === "" ? null : (edits[e.id] ?? e.original_value),
                    })),
                },
                locale,
                shop,
            );
        } finally {
            setRetryAllPending(false);
        }
    }, [edits, errors, locale, shop, row.id]);

    const statusTone = useMemo(() => statusToTone(row.status), [row.status]);

    const showRollback = row.is_rollback_eligible && row.status !== "rolled_back";
    const wasRolledBack = row.status === "rolled_back";

    return (
        <article className="flex flex-col gap-4">
            <section className={cn("rounded-lg border bg-card p-4 text-card-foreground sm:p-5", statusTone.border)}>
                <header className="flex items-start gap-3">
                    <StatusIcon status={row.status} className={cn("size-6 shrink-0", statusTone.icon)} />
                    <div className="flex-1">
                        <h2 className="font-semibold text-heading">{t(`headline.${row.status}`)}</h2>
                        <p className="mt-1 text-muted-foreground text-ui">
                            <bdi>{row.original_filename}</bdi>
                        </p>
                    </div>
                    {wasRolledBack ? <Badge variant="destructive">{t("status.rolled_back")}</Badge> : null}
                </header>

                <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                    <Stat label={t("totals.created")} value={fmt(row.created_count)} tone="success" />
                    <Stat label={t("totals.updated")} value={fmt(row.updated_count)} tone="info" />
                    <Stat label={t("totals.skipped")} value={fmt(row.skipped_count)} tone="muted" />
                    <Stat label={t("totals.failed")} value={fmt(row.failed_count)} tone="danger" />
                </dl>
                <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-muted-foreground text-meta">
                    <span>{t("facts.totalRows", { n: fmt(row.total_rows) })}</span>
                    <span>{t("facts.newCategories", { n: fmt(row.new_categories_count) })}</span>
                    <span>{t("facts.newTags", { n: fmt(row.new_tags_count) })}</span>
                    <span>{t("facts.queuedImages", { n: fmt(row.queued_images_count) })}</span>
                    <span>{t("facts.duration", { value: computeDuration(row, locale) })}</span>
                </p>
            </section>

            {showRollback ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning-border bg-warning-subtle p-4 text-ui">
                    <p className="flex items-center gap-2 text-warning">
                        <Undo2 className="size-4" aria-hidden />
                        {t("rollback.banner")}
                    </p>
                    <Button variant="outline" size="sm" onClick={() => setConfirmRollback(true)}>
                        <RotateCcw aria-hidden />
                        {t("rollback.cta")}
                    </Button>
                </div>
            ) : null}
            {wasRolledBack ? (
                <div className="rounded-md border border-danger-border bg-danger-subtle p-4 text-danger text-ui">
                    {t("rollback.afterMessage", {
                        at: row.rolled_back_at !== null ? formatDateTime(row.rolled_back_at, locale as Locale) : "",
                    })}
                </div>
            ) : null}
            {rollbackError !== null ? (
                <div className="rounded-md border border-danger-border bg-danger-subtle p-3 text-danger text-ui">
                    {rollbackError}
                </div>
            ) : null}

            {errors.length > 0 ? (
                <section className="rounded-lg border bg-card text-card-foreground">
                    <header className="flex flex-wrap items-center justify-between gap-3 border-b p-4 sm:p-5">
                        <h3 className="font-semibold text-heading">{t("errors.title")}</h3>
                        <div className="flex flex-wrap items-center gap-2">
                            <ReportProblemButton subject="import" entry={{ topic: "catalog" }} />
                            <Button size="sm" variant="outline" render={<Anchor href={importErrorReportUrl(row.id)} download />}>
                                <Download className="size-4" aria-hidden />
                                {t("errors.download")}
                            </Button>
                            {row.failed_count > 0 ? (
                                <Button size="sm" onClick={handleRetryAll} disabled={retryAllPending}>
                                    {retryAllPending ? <Spinner /> : <RefreshCw className="size-4" aria-hidden />}
                                    {t("errors.retryAll")}
                                </Button>
                            ) : null}
                        </div>
                    </header>

                    <ul className="divide-y">
                        {errors.map((err) => (
                            <OutcomeRow
                                key={err.id}
                                icon={err.severity === "error" ? <XCircle /> : <TriangleAlert />}
                                tone={err.severity === "error" ? "danger" : "warning"}
                                title={
                                    <>
                                        <span className="sr-only">{t(`severity.${err.severity}`)}: </span>
                                        {err.message}
                                    </>
                                }
                                rowLabel={
                                    <span className="inline-flex items-center gap-2">
                                        {t("errors.rowLabel", { n: fmt(err.row_number) })}
                                        {err.retried_at !== null ? (
                                            <Badge variant="outline" tone="success" className="py-px font-normal">
                                                {t("errors.retried")}
                                            </Badge>
                                        ) : null}
                                    </span>
                                }
                                meta={<OutcomeMeta sku={err.sku} field={err.column_name} />}
                            >
                                {err.column_name !== null ? (
                                    <div className="flex items-center gap-2 pt-1">
                                        <Input
                                            value={edits[err.id] ?? err.original_value ?? ""}
                                            onChange={(e) => setEdits((current) => ({ ...current, [err.id]: e.target.value }))}
                                            aria-label={err.column_name}
                                            className="h-8 max-w-xs text-ui"
                                            disabled={err.retried_at !== null}
                                        />
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => handleRetryRow(err)}
                                            disabledReason={err.retried_at !== null ? t("errors.alreadyRetried") : undefined}
                                        >
                                            <RefreshCw className="size-4" aria-hidden />
                                            {t("errors.retryRow")}
                                        </Button>
                                    </div>
                                ) : null}
                                {retryErrors[err.id] !== undefined ? (
                                    <p role="alert" className="text-danger text-meta leading-5">
                                        {retryErrors[err.id]}
                                    </p>
                                ) : null}
                            </OutcomeRow>
                        ))}
                    </ul>
                </section>
            ) : null}
            {!errorsLoaded && (row.failed_count > 0 || row.skipped_count > 0) ? (
                <section aria-busy className="rounded-lg border bg-card p-4 sm:p-5">
                    <span className="sr-only">{t("errors.loading")}</span>
                    <Skeleton className="h-6 w-48" />
                    <div className="mt-4 flex flex-col gap-2">
                        <Skeleton className="h-16 w-full" />
                        <Skeleton className="h-16 w-full" />
                    </div>
                </section>
            ) : null}

            <footer className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="primary" onClick={onBackToList}>
                    <PackagePlus className="size-4" aria-hidden />
                    {t("actions.viewProducts")}
                </Button>
                <Button variant="outline" onClick={onAnother}>
                    <Upload aria-hidden />
                    {t("actions.importAnother")}
                </Button>
                <Button variant="ghost" render={<Link href={routes.products.importHistory.generate() as never} />}>
                    <History className="size-4" aria-hidden />
                    {t("actions.history")}
                </Button>
            </footer>
            <AlertDialog open={confirmRollback} onOpenChange={setConfirmRollback}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("rollback.confirmTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("rollback.confirmDescription", {
                                created: fmt(row.created_count),
                                updated: fmt(row.updated_count),
                            })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <Button variant="ghost" onClick={() => setConfirmRollback(false)}>
                            {t("rollback.keep")}
                        </Button>
                        <Button variant="outline" tone="danger" onClick={handleRollback} disabled={rollbackPending}>
                            {rollbackPending ? <Spinner /> : <Undo2 aria-hidden />}
                            {t("rollback.cta")}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </article>
    );
}

function statusToTone(status: ProductImportRow["status"]): { border: string; icon: string } {
    if (status === "completed") return { border: "border-success-border", icon: "text-success" };
    if (status === "completed_with_errors") return { border: "border-warning-border", icon: "text-warning" };
    if (status === "failed") return { border: "border-danger-border", icon: "text-danger" };
    if (status === "cancelled") return { border: "border-input", icon: "text-muted-foreground" };
    if (status === "rolled_back") return { border: "border-danger-border", icon: "text-danger" };
    return { border: "border-input", icon: "text-muted-foreground" };
}

function StatusIcon({ status, className }: { status: ProductImportRow["status"]; className: string }): React.JSX.Element {
    if (status === "completed_with_errors") return <TriangleAlert className={className} aria-hidden />;
    if (status === "failed" || status === "rolled_back") return <XCircle className={className} aria-hidden />;
    if (status === "cancelled") return <CircleSlash className={className} aria-hidden />;
    return <CheckCircle2 className={className} aria-hidden />;
}

function computeDuration(row: ProductImportRow, locale: string): string {
    if (row.started_at === null || row.finished_at === null) return "—";
    const startMs = new Date(row.started_at).getTime();
    const endMs = new Date(row.finished_at).getTime();
    const seconds = Math.max(0, Math.round((endMs - startMs) / 1000));
    const minutes = Math.floor(seconds / 60);
    const format = (value: number, unit: "minute" | "second") =>
        new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }).format(value);
    if (minutes === 0) return format(seconds, "second");
    return `${format(minutes, "minute")} ${format(seconds % 60, "second")}`;
}

interface StatProps {
    label: string;
    value: string;
    tone: "success" | "info" | "muted" | "danger";
}

function Stat({ label, value, tone }: StatProps): React.JSX.Element {
    return (
        <div className="flex flex-col gap-1">
            <dt className="flex items-center gap-1.5 text-muted-foreground text-meta">
                <span
                    aria-hidden
                    className={cn(
                        "size-1.5 rounded-full",
                        tone === "success" && "bg-success",
                        tone === "info" && "bg-info",
                        tone === "muted" && "bg-border-strong",
                        tone === "danger" && "bg-danger-solid",
                    )}
                />
                {label}
            </dt>
            <dd className="font-semibold text-kpi tabular-nums">{value}</dd>
        </div>
    );
}
