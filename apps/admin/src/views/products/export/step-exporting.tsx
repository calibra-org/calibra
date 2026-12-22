"use client";

import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { ChevronRight, Minimize2, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { cancelExport, getExport, streamExport } from "#/lib/exports/api";
import type { ProductExportRow, ProductExportStreamEvent } from "#/lib/exports/types";
import { formatNumber } from "#/lib/format";
import { useShopSlug } from "#/lib/shop/shop-context";
import { cn } from "#/lib/utils";

import { formatBytes } from "./format-bytes";

export interface StepExportingProps {
    exportRow: ProductExportRow;
    onFinished: (row: ProductExportRow, token: string | null) => void;
    onBackToList: () => void;
    /** How far the run is, for the browser tab. */
    onProgress?: (percent: number) => void;
}

const SLOW_CHUNK_THRESHOLD_MS = 5000;
const POLLING_INTERVAL_MS = 1500;

/**
 * Step 2 — live progress for the export run. Mirrors `StepImporting` exactly: SSE primary,
 * polling fallback, slow-chunk indicator after 5s of silence, cancel + background-mode buttons,
 * Notification API permission ask on entry, terminal-event → `onFinished` hand-off.
 *
 * Captures the signed-URL `token` from the runner's `complete` event so Step 3 has it for the
 * download link — the token is never stored on the DB row in plaintext, only its hash.
 */
export function StepExporting({ exportRow, onFinished, onBackToList, onProgress }: StepExportingProps): React.JSX.Element {
    const t = useTranslations("ProductsExport.exporting");
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const fmt = useCallback((n: number) => (locale === "fa" ? toPersianDigits(n) : String(n)), [locale]);

    const [row, setRow] = useState<ProductExportRow>(exportRow);
    const [streamOpen, setStreamOpen] = useState(false);
    const [pollingActive, setPollingActive] = useState(false);
    const [lastEventAt, setLastEventAt] = useState<number>(Date.now());
    const [slow, setSlow] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const tokenRef = useRef<string | null>(null);
    const finishedRef = useRef(false);

    useEffect(() => {
        if (typeof Notification !== "undefined" && Notification.permission === "default") {
            void Notification.requestPermission();
        }
    }, []);

    // oxlint-disable-next-line react/exhaustive-deps -- see end-of-effect note
    useEffect(() => {
        if (finishedRef.current) return;
        let cancelled = false;

        const finalize = async () => {
            if (finishedRef.current) return;
            finishedRef.current = true;
            try {
                const response = await getExport(exportRow.id, locale);
                if (typeof Notification !== "undefined" && Notification.permission === "granted") {
                    new Notification(deriveNotificationTitle(response.data.status, t), {
                        body: deriveNotificationBody(response.data, t, locale),
                    });
                }
                /**
                 * Prefer the token from the SSE complete event (already in `tokenRef`); fall
                 * back to the freshly minted one the /show endpoint hands back when SSE was
                 * missed (operator refreshed mid-stream, came back from a deep-link, etc.).
                 */
                onFinished(response.data, tokenRef.current ?? response.download_token);
            } catch {
                /** Last-ditch fallback when the GET also fails — hand back the initial row. */
                onFinished(exportRow, tokenRef.current);
            }
        };

        const applyEvent = (event: ProductExportStreamEvent) => {
            setLastEventAt(Date.now());
            setSlow(false);
            if (event.type === "reading_products" || event.type === "chunk_start" || event.type === "chunk_complete") {
                const p = event.payload;
                setRow((current) => ({
                    ...current,
                    status: p?.status ?? current.status,
                    processed_rows: p?.processed ?? current.processed_rows,
                    total_rows: p?.total ?? p?.total_products ?? current.total_rows,
                }));
                return;
            }
            if (event.type === "complete") {
                tokenRef.current = (event.payload?.token as string | undefined) ?? null;
                void finalize();
                return;
            }
            if (event.type === "failed" || event.type === "cancelled") {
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
                const response = await getExport(exportRow.id, locale);
                if (cancelled || finishedRef.current) return;
                setRow(response.data);
                if (
                    response.data.status === "completed" ||
                    response.data.status === "completed_with_errors" ||
                    response.data.status === "failed" ||
                    response.data.status === "cancelled"
                ) {
                    finishedRef.current = true;
                    onFinished(response.data, tokenRef.current ?? response.download_token);
                }
            } catch {
                /** GET failure isn't fatal — SSE / polling will recover. */
            }
        })();

        const unsubscribe = streamExport(exportRow.id, {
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
         * catch-fallback inside `finalize()` uses the immutable `exportRow` prop.
         */
    }, [exportRow, locale, onFinished, t]);

    useEffect(() => {
        if (!pollingActive || finishedRef.current) return;
        const interval = setInterval(() => {
            getExport(exportRow.id, locale)
                .then((response) => {
                    setRow(response.data);
                    setLastEventAt(Date.now());
                    setSlow(false);
                    if (
                        response.data.status === "completed" ||
                        response.data.status === "completed_with_errors" ||
                        response.data.status === "failed" ||
                        response.data.status === "cancelled"
                    ) {
                        if (!finishedRef.current) {
                            finishedRef.current = true;
                            onFinished(response.data, tokenRef.current ?? response.download_token);
                        }
                    }
                })
                .catch(() => undefined);
        }, POLLING_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [pollingActive, exportRow.id, locale, onFinished]);

    useEffect(() => {
        if (finishedRef.current) return;
        const timer = setInterval(() => {
            if (Date.now() - lastEventAt > SLOW_CHUNK_THRESHOLD_MS) setSlow(true);
        }, 1000);
        return () => clearInterval(timer);
    }, [lastEventAt]);

    const handleCancel = useCallback(async () => {
        setCancelling(true);
        try {
            await cancelExport(exportRow.id, locale, shop);
        } finally {
            setCancelling(false);
        }
    }, [exportRow.id, locale, shop]);

    const percent = row.total_rows === 0 ? 0 : Math.min(100, Math.round((row.processed_rows / row.total_rows) * 100));
    useEffect(() => onProgress?.(percent), [onProgress, percent]);

    return (
        <article className="rounded-lg border bg-card p-6 text-card-foreground">
            <header className="flex items-start justify-between gap-3">
                <div>
                    <h2 className="font-semibold text-heading">{t("title")}</h2>
                    <p className="mt-1 text-muted-foreground text-ui">{t("subtitle")}</p>
                </div>
                <ConnectionPill state={streamOpen ? "sse" : pollingActive ? "polling" : "connecting"} />
            </header>

            <section className="mt-6">
                <div className="flex items-baseline justify-between gap-2">
                    <span className="text-muted-foreground text-ui">
                        {t("processedOfTotal", { processed: fmt(row.processed_rows), total: fmt(row.total_rows) })}
                    </span>
                    <span className="font-semibold text-kpi">{fmt(percent)}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                    <div
                        className="h-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none"
                        style={{ width: `${percent}%` }}
                    />
                </div>
                {slow ? (
                    <p className="mt-2 flex items-center gap-2 text-warning text-meta">
                        <Spinner size="sm" />
                        {t("slowChunk", { row: fmt(row.processed_rows + 1) })}
                    </p>
                ) : null}
            </section>

            <footer className="mt-6 flex flex-wrap items-center justify-end gap-2">
                <Button variant="outline" size="sm" onClick={handleCancel} disabled={cancelling}>
                    {cancelling ? <Spinner /> : <X className="size-4" aria-hidden />}
                    {t("cancel")}
                </Button>
                <Button variant="outline" size="sm" onClick={onBackToList}>
                    <Minimize2 className="size-4" aria-hidden />
                    {t("background")}
                    <ChevronRight className="size-4 rtl:rotate-180" aria-hidden />
                </Button>
            </footer>
        </article>
    );
}

function ConnectionPill({ state }: { state: "sse" | "polling" | "connecting" }): React.JSX.Element {
    const t = useTranslations("ProductsExport.exporting.connection");
    const color = state === "sse" ? "bg-success" : state === "polling" ? "bg-warning" : "bg-muted-foreground";
    return (
        <span className="flex items-center gap-1.5 text-muted-foreground text-meta">
            <span className={cn("size-1.5 rounded-full", color)} aria-hidden />
            {t(state)}
        </span>
    );
}

type NotificationTranslator = (key: string, values?: Record<string, string>) => string;

/** Desktop-notification title for a finished export, in the active locale. */
function deriveNotificationTitle(status: string, t: NotificationTranslator): string {
    if (status === "completed") return t("notification.completed");
    if (status === "failed") return t("notification.failed");
    if (status === "cancelled") return t("notification.cancelled");
    return t("notification.status");
}

/** Desktop-notification body: exported row count and file size in the active numeral system. */
function deriveNotificationBody(row: ProductExportRow, t: NotificationTranslator, locale: Locale): string {
    const fmt = (n: number) => formatNumber(n, locale);
    return t("notification.body", { rows: fmt(row.processed_rows), size: formatBytes(row.file_size_bytes, fmt) });
}
