"use client";

import type { AdminSchemas } from "@calibra/sdk";

import { apiGet } from "#/lib/queries/api-client";
import { getTransmit } from "#/lib/transmit";

/** One queued orders export, as `GET /orders/exports/:id` returns it. */
export type OrderExportRow = AdminSchemas["schemas"]["AdminOrderExport"];

export interface OrderExportShowResponse {
    data: OrderExportRow;
    /** Fresh signed download token while the file is downloadable, else `null`. */
    download_token: string | null;
}

/** Progress events on Transmit `order-exports/:id` (see the api's `order_export_runner`). */
export interface OrderExportStreamEvent {
    type: "started" | "progress" | "complete" | "failed";
    exportId: number;
    at: string;
    payload?: { total?: number; processed?: number; row_count?: number; token?: string; message?: string };
}

export function isTerminalOrderExport(status: OrderExportRow["status"]): boolean {
    return status === "completed" || status === "failed";
}

export function getOrderExport(id: number, locale: string, signal?: AbortSignal): Promise<OrderExportShowResponse> {
    return apiGet(`orders/exports/${id}`, { locale, signal });
}

/** Same-origin proxy URL for the finished file — `token` comes from the stream or {@link getOrderExport}. */
export function orderExportDownloadUrl(id: number, token: string): string {
    return `/api/admin/orders/exports/${id}/download?${new URLSearchParams({ token }).toString()}`;
}

/** Starts a browser download of `href` without navigating away from the panel. */
export function triggerDownload(href: string): void {
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.rel = "noopener";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
}

/**
 * Downloads a finished export with a freshly minted token. The api keeps one rolling token hash per
 * export and every `GET /orders/exports/:id` rotates it, so a token captured earlier (the stream's
 * `complete` event, another tab, the bell) may already be dead. `fallbackToken` covers the window
 * where the job has published `complete` but its transaction has not committed yet, so the row
 * still reads as unfinished. Resolves `false` when there was nothing to download.
 */
export async function downloadOrderExport(id: number, locale: string, fallbackToken: string | null = null): Promise<boolean> {
    let token = fallbackToken;
    try {
        const response = await getOrderExport(id, locale);
        token = response.download_token ?? fallbackToken;
    } catch {
        /** Keep the fallback token, if any. */
    }
    if (token === null) return false;
    triggerDownload(orderExportDownloadUrl(id, token));
    return true;
}

/**
 * Subscribes to an order export's progress over the shared Transmit connection — the same shape
 * as the product exporter's `streamExport`. Returns an unsubscriber the caller MUST invoke.
 */
export function streamOrderExport(
    id: number,
    handlers: { onEvent: (event: OrderExportStreamEvent) => void; onOpen?: () => void; onError?: () => void },
): () => void {
    const subscription = getTransmit().subscription(`order-exports/${id}`);
    let alive = true;
    const off = subscription.onMessage<OrderExportStreamEvent>((event) => {
        if (!alive) return;
        handlers.onEvent(event);
        if (event.type === "complete" || event.type === "failed") {
            alive = false;
            off();
            void subscription.delete();
        }
    });
    void subscription
        .create()
        .then(() => handlers.onOpen?.())
        .catch(() => handlers.onError?.());
    return () => {
        if (!alive) return;
        alive = false;
        off();
        void subscription.delete();
    };
}
