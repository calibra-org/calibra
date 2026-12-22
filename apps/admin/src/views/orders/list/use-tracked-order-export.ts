"use client";

import { useTabJob } from "@raayti/panel-kit/tab";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { toast } from "#/components/ui/toast";
import {
    downloadOrderExport,
    getOrderExport,
    isTerminalOrderExport,
    type OrderExportRow,
    type OrderExportStreamEvent,
    streamOrderExport,
} from "#/lib/order-exports/api";
import { shopStorageKey } from "#/lib/shop/shop-storage";
import { useTabJobOf } from "#/lib/tab/job";

/** Per-viewer convenience: the export being tracked survives a reload of the orders list. */
const STORAGE_KEY = "raayti.admin.orders.trackedExport";
const POLLING_INTERVAL_MS = 2000;

function readStoredId(): number | null {
    try {
        const raw = window.localStorage.getItem(shopStorageKey(STORAGE_KEY));
        const id = raw === null ? Number.NaN : Number(raw);
        return Number.isInteger(id) && id > 0 ? id : null;
    } catch {
        return null;
    }
}

function writeStoredId(id: number | null): void {
    try {
        if (id === null) window.localStorage.removeItem(shopStorageKey(STORAGE_KEY));
        else window.localStorage.setItem(shopStorageKey(STORAGE_KEY), String(id));
    } catch {
        /** Storage blocked (private window, cleared site data) — tracking just won't survive a reload. */
    }
}

export interface TrackedOrderExport {
    row: OrderExportRow | null;
    /** The file is ready: either the row says so or the stream announced `complete` with a token. */
    canDownload: boolean;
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
    const rowRef = useRef<OrderExportRow | null>(null);

    useEffect(() => {
        rowRef.current = row;
    }, [row]);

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
                                  onAction: () => void downloadOrderExport(finished.id, locale, downloadToken),
                              },
                },
            });
        },
        [t, locale],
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
        if (row !== null) void downloadOrderExport(row.id, locale, token);
    }, [row, token, locale]);

    /** Restore the export tracked before a reload. */
    useEffect(() => {
        const id = readStoredId();
        if (id === null) return;
        const controller = new AbortController();
        getOrderExport(id, locale, controller.signal)
            .then((response) => {
                /** Only an export that already finished is "announced"; a running one still toasts when it lands. */
                if (isTerminalOrderExport(response.data.status)) announcedRef.current = response.data.id;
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
            /**
             * Terminal. The job publishes before its transaction commits, so a re-read can still see
             * the row unfinished — then the event itself is the truth. A committed re-read mints a
             * new token (rotating the hash), so its token wins over the streamed one.
             */
            const streamed = event.payload?.token ?? null;
            const fromEvent = (): void => {
                const current = rowRef.current;
                if (cancelled || current === null) return;
                const completed = event.type === "complete";
                settle({
                    data: {
                        ...current,
                        status: completed ? "completed" : "failed",
                        processed_rows: event.payload?.row_count ?? current.processed_rows,
                        is_downloadable: completed && streamed !== null,
                    },
                    download_token: streamed,
                });
            };
            getOrderExport(rowId, locale)
                .then((response) => {
                    if (!isTerminalOrderExport(response.data.status)) {
                        fromEvent();
                        return;
                    }
                    settle({ data: response.data, download_token: response.download_token ?? streamed });
                })
                .catch(fromEvent);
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

    useTabJob(
        useTabJobOf({
            running: row !== null && !terminal,
            percent: row === null || row.total_rows === 0 ? 0 : (row.processed_rows / row.total_rows) * 100,
            status: terminal ? row.status : null,
            done: "ready",
        }),
    );

    const canDownload = row !== null && row.status === "completed" && (token !== null || row.is_downloadable);
    return { row, canDownload, track, dismiss, download };
}
