"use client";

import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { ArrowEnd, Bell, Check, X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cancelImport, getImport, streamImport } from "#/lib/imports/api";
import type { ProductImportRow, ProductImportStreamEvent } from "#/lib/imports/types";
import { useShopSlug } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";

export interface StepImportingProps {
    importRow: ProductImportRow;
    onFinished: (importRow: ProductImportRow) => void;
    onBackToList: () => void;
    /** How far the run is, for the browser tab. */
    onProgress?: (percent: number) => void;
}

const SLOW_CHUNK_THRESHOLD_MS = 5000;
const POLLING_INTERVAL_MS = 1500;

/**
 * Step 3 — live progress UI fed by the SSE stream (with polling fallback if the stream errors).
 * Owns the slow-chunk indicator, the cancel + background-mode buttons, and the Notification API
 * permission prompt on entry. Calls `onFinished(row)` once a terminal event lands so the wizard
 * jumps to Step 4.
 */
export function StepImporting({ importRow, onFinished, onBackToList, onProgress }: StepImportingProps): React.JSX.Element {
    const t = useTranslations("ProductsImport.importing");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const fmt = useCallback((n: number) => (locale === "fa" ? toPersianDigits(n) : String(n)), [locale]);

    const [row, setRow] = useState<ProductImportRow>(importRow);
    const [streamOpen, setStreamOpen] = useState(false);
    const [pollingActive, setPollingActive] = useState(false);
    const [lastEventAt, setLastEventAt] = useState<number>(Date.now());
    const [slow, setSlow] = useState(false);
    const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("default");
    const [cancelling, setCancelling] = useState(false);
    const [confirmCancel, setConfirmCancel] = useState(false);

    const finishedRef = useRef(false);

    /** Read the current notification permission; asking is left to the operator's explicit click. */
    useEffect(() => {
        setNotificationPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    }, []);

    const askForNotification = useCallback(() => {
        if (typeof Notification === "undefined") return;
        void Notification.requestPermission().then((perm) => setNotificationPermission(perm));
    }, []);

    /** Open SSE stream. */
    // oxlint-disable-next-line react/exhaustive-deps -- see end-of-effect note
    useEffect(() => {
        if (finishedRef.current) return;
        let cancelled = false;

        const finalize = async () => {
            if (finishedRef.current) return;
            finishedRef.current = true;
            try {
                const { data } = await getImport(importRow.id, locale);
                if (typeof Notification !== "undefined" && Notification.permission === "granted") {
                    new Notification(deriveNotificationTitle(data.status, t), {
                        body: deriveNotificationBody(data, t, locale),
                    });
                }
                onFinished(data);
            } catch {
                /** Last-ditch fallback when the GET also fails — hand back the initial row. */
                onFinished(importRow);
            }
        };

        const applyEvent = (event: ProductImportStreamEvent) => {
            setLastEventAt(Date.now());
            setSlow(false);
            if (event.type === "progress" || event.type === "chunk_start" || event.type === "chunk_complete") {
                const p = event.payload;
                setRow((current) => ({
                    ...current,
                    status: p?.status ?? current.status,
                    processed_rows: p?.processed ?? current.processed_rows,
                    total_rows: p?.total ?? current.total_rows,
                    created_count: p?.created ?? current.created_count,
                    updated_count: p?.updated ?? current.updated_count,
                    skipped_count: p?.skipped ?? current.skipped_count,
                    failed_count: p?.failed ?? current.failed_count,
                }));
                return;
            }
            if (
                event.type === "complete" ||
                event.type === "failed" ||
                event.type === "cancelled" ||
                event.type === "rolled_back"
            ) {
                void finalize();
            }
        };

        /**
         * Reconcile against the row's true backend state before opening SSE. Without this,
         * a wizard that mounts on a row whose terminal event already fired (operator
         * refreshed mid-run, came back from a deep-link, api/queue worker was restarted
         * mid-run and the terminal broadcast was lost) sits forever on the in-progress
         * screen — SSE only delivers events that occur *after* it subscribes.
         */
        void (async () => {
            try {
                const { data } = await getImport(importRow.id, locale);
                if (cancelled || finishedRef.current) return;
                setRow(data);
                if (
                    data.status === "completed" ||
                    data.status === "completed_with_errors" ||
                    data.status === "failed" ||
                    data.status === "cancelled" ||
                    data.status === "rolled_back"
                ) {
                    finishedRef.current = true;
                    onFinished(data);
                }
            } catch {
                /** GET failure isn't fatal — SSE / polling will recover. */
            }
        })();

        const unsubscribe = streamImport(importRow.id, {
            onOpen: () => {
                if (cancelled) return;
                setStreamOpen(true);
                setPollingActive(false);
            },
            onError: () => {
                if (cancelled) return;
                setStreamOpen(false);
                setPollingActive(true);
            },
            onEvent: (event) => {
                if (cancelled) return;
                applyEvent(event);
            },
        });
        return () => {
            cancelled = true;
            unsubscribe();
        };
        /**
         * Intentionally omit `row` from deps — including it tears the SSE down + re-opens it
         * on every progress update, which guarantees event loss between unsubscribe and
         * resubscribe. The handlers reach `row` via `setRow((current) => …)` instead, and the
         * catch-fallback inside `finalize()` uses the immutable `importRow` prop.
         */
    }, [importRow, locale, onFinished, t]);

    /** Polling fallback. */
    useEffect(() => {
        if (!pollingActive || finishedRef.current) return;
        const interval = setInterval(() => {
            getImport(importRow.id, locale)
                .then(({ data }) => {
                    setRow(data);
                    setLastEventAt(Date.now());
                    setSlow(false);
                    if (
                        data.status === "completed" ||
                        data.status === "completed_with_errors" ||
                        data.status === "failed" ||
                        data.status === "cancelled" ||
                        data.status === "rolled_back"
                    ) {
                        if (!finishedRef.current) {
                            finishedRef.current = true;
                            onFinished(data);
                        }
                    }
                })
                .catch(() => {
                    /** Network blip — keep polling. */
                });
        }, POLLING_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [pollingActive, importRow.id, locale, onFinished]);

    /** Slow-chunk indicator: if no event lands within 5s, surface a soft hint. */
    useEffect(() => {
        if (finishedRef.current) return;
        const timer = setInterval(() => {
            if (Date.now() - lastEventAt > SLOW_CHUNK_THRESHOLD_MS) {
                setSlow(true);
            }
        }, 1000);
        return () => clearInterval(timer);
    }, [lastEventAt]);

    const handleCancel = useCallback(async () => {
        setCancelling(true);
        try {
            await cancelImport(importRow.id, locale, shop);
            setConfirmCancel(false);
        } finally {
            setCancelling(false);
        }
    }, [importRow.id, locale, shop]);

    const percent = row.total_rows === 0 ? 0 : Math.min(100, Math.round((row.processed_rows / row.total_rows) * 100));
    useEffect(() => onProgress?.(percent), [onProgress, percent]);

    return (
        <article className="rounded-lg border bg-card text-card-foreground">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b p-4 sm:p-5">
                <div className="flex flex-col gap-1">
                    <h2 className="font-semibold text-heading">{t("title")}</h2>
                    <p className="text-muted-foreground text-ui">
                        <bdi>{row.original_filename}</bdi>
                    </p>
                </div>
                <ConnectionPill state={streamOpen ? "sse" : pollingActive ? "polling" : "connecting"} />
            </header>

            <section className="p-4 sm:p-5" aria-labelledby="import-progress-label">
                <div className="flex items-baseline justify-between gap-2">
                    <span id="import-progress-label" className="text-muted-foreground text-ui">
                        {t("processedOfTotal", { processed: fmt(row.processed_rows), total: fmt(row.total_rows) })}
                    </span>
                    <span className="font-semibold text-kpi tabular-nums">{fmt(percent)}٪</span>
                </div>
                <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                    <div
                        className="h-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none"
                        style={{ width: `${percent}%` }}
                    />
                </div>
                <p
                    aria-live="polite"
                    className={cn("mt-2 flex min-h-4 items-center gap-2 text-muted-foreground text-meta", !slow && "invisible")}
                >
                    <Spinner size="sm" />
                    {t("slowChunk", { row: fmt(row.processed_rows + 1) })}
                </p>

                <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                    <Counter label={t("created")} value={fmt(row.created_count)} tone="success" />
                    <Counter label={t("updated")} value={fmt(row.updated_count)} tone="info" />
                    <Counter label={t("skipped")} value={fmt(row.skipped_count)} tone="muted" />
                    <Counter label={t("failed")} value={fmt(row.failed_count)} tone="danger" />
                </dl>
            </section>

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t p-4 sm:px-5">
                <NotifySlot permission={notificationPermission} onAsk={askForNotification} />
                <div className="flex flex-wrap items-center gap-2">
                    <Button variant="ghost" tone="danger" onClick={() => setConfirmCancel(true)}>
                        <X aria-hidden />
                        {t("cancel")}
                    </Button>
                    <Button variant="outline" onClick={onBackToList}>
                        {t("background")}
                        <ArrowEnd aria-hidden />
                    </Button>
                </div>
            </footer>

            <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("cancelConfirm.title")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("cancelConfirm.description", { done: fmt(row.created_count + row.updated_count) })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
                            {t("cancelConfirm.keep")}
                        </Button>
                        <Button variant="outline" tone="danger" onClick={handleCancel} disabled={cancelling}>
                            {cancelling ? <Spinner /> : null}
                            {t("cancelConfirm.confirm")}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </article>
    );
}

/** One fixed slot for the desktop-notification opt-in: a button until asked, then a one-line status. */
function NotifySlot({
    permission,
    onAsk,
}: {
    permission: NotificationPermission | "unsupported";
    onAsk: () => void;
}): React.JSX.Element {
    const t = useTranslations("ProductsImport.importing.notify");
    if (permission === "unsupported") return <span />;
    if (permission === "default") {
        return (
            <Button variant="ghost" size="sm" onClick={onAsk}>
                <Bell aria-hidden />
                {t("ask")}
            </Button>
        );
    }
    return (
        <span className="flex h-8 items-center gap-1.5 text-muted-foreground text-meta">
            {permission === "granted" ? (
                <Check className="size-3.5 text-success" aria-hidden />
            ) : (
                <Bell className="size-3.5" aria-hidden />
            )}
            {permission === "granted" ? t("granted") : t("denied")}
        </span>
    );
}

type NotificationTranslator = (key: string, values?: Record<string, string>) => string;

/** Desktop-notification title for a finished import, in the active locale. */
function deriveNotificationTitle(status: string, t: NotificationTranslator): string {
    if (status === "completed") return t("notification.completed");
    if (status === "completed_with_errors") return t("notification.completedWithErrors");
    if (status === "failed") return t("notification.failed");
    if (status === "cancelled") return t("notification.cancelled");
    return t("notification.status");
}

/** Desktop-notification body: created / updated / failed counts in the active numeral system. */
function deriveNotificationBody(row: ProductImportRow, t: NotificationTranslator, locale: Locale): string {
    return t("notification.body", {
        created: formatNumber(row.created_count, locale),
        updated: formatNumber(row.updated_count, locale),
        failed: formatNumber(row.failed_count, locale),
    });
}

function Counter({
    label,
    value,
    tone,
}: {
    label: string;
    value: string;
    tone: "success" | "info" | "muted" | "danger";
}): React.JSX.Element {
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
            <dd className="font-semibold text-heading tabular-nums">{value}</dd>
        </div>
    );
}

function ConnectionPill({ state }: { state: "sse" | "polling" | "connecting" }): React.JSX.Element {
    const t = useTranslations("ProductsImport.importing.connection");
    const label = t(state);
    const color = state === "sse" ? "bg-success" : state === "polling" ? "bg-warning" : "bg-muted-foreground";
    return (
        <span className="flex items-center gap-1.5 text-muted-foreground text-meta">
            <span className={cn("size-1.5 rounded-full", color)} aria-hidden />
            {label}
        </span>
    );
}
