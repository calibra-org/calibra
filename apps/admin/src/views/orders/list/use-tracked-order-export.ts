"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { toast } from "#/components/ui/toast";
import {
    getOrderExport,
    isTerminalOrderExport,
    type OrderExportRow,
    type OrderExportStreamEvent,
    orderExportDownloadUrl,
    streamOrderExport,
    triggerDownload,
} from "#/lib/order-exports/api";

/** Per-viewer convenience: the export being tracked survives a reload of the orders list. */
const STORAGE_KEY = "calibra.admin.orders.trackedExport";
const POLLING_INTERVAL_MS = 2000;

function readStoredId(): number | null {
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        const id = raw === null ? Number.NaN : Number(raw);
        return Number.isInteger(id) && id > 0 ? id : null;
    } catch {
        return null;
    }
}

function writeStoredId(id: number | null): void {
    try {
        if (id === null) window.localStorage.removeItem(STORAGE_KEY);
        else window.localStorage.setItem(STORAGE_KEY, String(id));
    } catch {
        /** Storage blocked (private window, cleared site data) — tracking just won't survive a reload. */
    }
}

export interface TrackedOrderExport {
    row: OrderExportRow | null;
    /** Signed download token once the file is ready. */
    token: string | null;
    /** Start tracking a freshly queued (or re-returned in-flight) export. */
    track: (row: OrderExportRow) => void;
    dismiss: () => void;
    download: () => void;
}

/**
 * Follows one queued orders export to completion — the product export wizard's pattern without the
 * wizard: reconcile against `GET /orders/exports/:id` first (a terminal event that fired before we
 * subscribed is otherwise lost), then live progress over Transmit, with polling as the fallback when
 * the subscription can't be opened. On completion a toast offers the download; the pill keeps the
 * link until the operator dismisses it.
 */
export function useTrackedOrderExport(locale: string): TrackedOrderExport {
    const t = useTranslations("Orders.list");
    const [row, setRow] = useState<OrderExportRow | null>(null);
    const [token, setToken] = useState<string | null>(null);
    const [polling, setPolling] = useState(false);
    const announcedRef = useRef<number | null>(null);

    const announce = useCallback(
        (finished: OrderExportRow, downloadToken: string | null) => {
            if (announcedRef.current === finished.id) return;
            announcedRef.current = finished.id;
            if (finished.status === "failed") {
                toast.add({ title: t("exportQueuedFailed"), timeout: 6000, data: { tone: "error" } });
                return;
            }
            toast.add({
                title: t("exportReady", { count: finished.processed_rows }),
                timeout: 10_000,
                data: {
                    tone: "success",
                    action:
                        downloadToken === null
                            ? undefined
                            : {
                                  label: t("exportDownload"),
                                  onAction: () => triggerDownload(orderExportDownloadUrl(finished.id, downloadToken)),
                              },
                },
            });
        },
        [t],
    );

    const track = useCallback(
        (next: OrderExportRow) => {
            writeStoredId(next.id);
            announcedRef.current = null;
            setToken(null);
            setRow(next);
            /** Already finished by the time the queue call returned — fetch the token and announce now. */
            if (isTerminalOrderExport(next.status)) {
                getOrderExport(next.id, locale)
                    .then((response) => {
                        setRow(response.data);
                        setToken(response.download_token);
                        announce(response.data, response.download_token);
                    })
                    .catch(() => undefined);
            }
        },
        [locale, announce],
    );

    const dismiss = useCallback(() => {
        writeStoredId(null);
        setRow(null);
        setToken(null);
        setPolling(false);
    }, []);

    const download = useCallback(() => {
        if (row !== null && token !== null) triggerDownload(orderExportDownloadUrl(row.id, token));
    }, [row, token]);

    /** Restore the export tracked before a reload. */
    useEffect(() => {
        const id = readStoredId();
        if (id === null) return;
        const controller = new AbortController();
        getOrderExport(id, locale, controller.signal)
            .then((response) => {
                announcedRef.current = response.data.id;
                setRow(response.data);
                setToken(response.download_token);
            })
            .catch(() => writeStoredId(null));
        return () => controller.abort();
    }, [locale]);

    const rowId = row?.id ?? null;
    const terminal = row !== null && isTerminalOrderExport(row.status);

    useEffect(() => {
        if (rowId === null || terminal) return;
        let cancelled = false;

        const settle = (response: { data: OrderExportRow; download_token: string | null }) => {
            if (cancelled) return;
            setRow(response.data);
            if (isTerminalOrderExport(response.data.status)) {
                setToken(response.download_token);
                announce(response.data, response.download_token);
            }
        };

        const applyEvent = (event: OrderExportStreamEvent) => {
            if (event.type === "started" || event.type === "progress") {
                setRow((current) =>
                    current === null
                        ? current
                        : {
                              ...current,
                              status: "running",
                              total_rows: event.payload?.total ?? current.total_rows,
                              processed_rows: event.payload?.processed ?? current.processed_rows,
                          },
                );
                return;
            }
            /** Terminal: re-read the row for the final counts; prefer the token the event carried. */
            const streamed = event.payload?.token ?? null;
            getOrderExport(rowId, locale)
                .then((response) => settle({ data: response.data, download_token: streamed ?? response.download_token }))
                .catch(() => undefined);
        };

        getOrderExport(rowId, locale)
            .then((response) => {
                if (isTerminalOrderExport(response.data.status)) settle(response);
            })
            .catch(() => undefined);

        const unsubscribe = streamOrderExport(rowId, {
            onEvent: (event) => {
                if (!cancelled) applyEvent(event);
            },
            onOpen: () => setPolling(false),
            onError: () => setPolling(true),
        });
        return () => {
            cancelled = true;
            unsubscribe();
        };
    }, [rowId, terminal, locale, announce]);

    useEffect(() => {
        if (!polling || rowId === null || terminal) return;
        const interval = setInterval(() => {
            getOrderExport(rowId, locale)
                .then((response) => {
                    setRow(response.data);
                    if (isTerminalOrderExport(response.data.status)) {
                        setToken(response.download_token);
                        announce(response.data, response.download_token);
                    }
                })
                .catch(() => undefined);
        }, POLLING_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [polling, rowId, terminal, locale, announce]);

    return { row, token, track, dismiss, download };
}
