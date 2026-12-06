"use client";

/**
 * Browser-side client for the CSV importer endpoints. Uses `apiGet` / `apiMutate` for JSON paths
 * and raw `fetch` for the multipart upload + SSE stream, since the helpers don't support those
 * shapes. CSRF token is included on every mutation (multipart upload included).
 */

import { readCsrfCookie } from "#/lib/cookie-names";
import type {
    PreviewResult,
    ProductImportChangeRow,
    ProductImportErrorRow,
    ProductImportRow,
    ProductImportStreamEvent,
    ProductImportUploadResponse,
} from "#/lib/imports/types";
import { adminProxyUrl, apiGet, apiMutate } from "#/lib/queries/api-client";
import { getTransmit } from "#/lib/transmit";

const getCsrfToken = readCsrfCookie;

export interface UploadOptions {
    /** The shop the import lands in; captured at hook render, never read from module state. */
    shop: string;
    file: File;
    locale: string;
    delimiter?: "auto" | "," | ";" | "\t";
    encoding?: "auto" | "utf-8" | "windows-1256";
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
}

/**
 * Multipart upload to `/api/admin/<shop>/products/import/upload`. Implemented with `XMLHttpRequest`
 * (not `fetch`) so we get a real upload-progress event the dropzone needs. The proxy forwards the
 * body as-is.
 */
export function uploadImportFile(options: UploadOptions): Promise<ProductImportUploadResponse> {
    return new Promise((resolve, reject) => {
        const csrf = getCsrfToken();
        if (csrf === undefined) {
            reject(new Error("missing csrf token cookie"));
            return;
        }
        const form = new FormData();
        form.append("file", options.file);
        if (options.delimiter !== undefined) form.append("delimiter", options.delimiter);
        if (options.encoding !== undefined) form.append("encoding", options.encoding);

        const xhr = new XMLHttpRequest();
        xhr.open("POST", adminProxyUrl("products/import/upload", undefined, options.shop));
        xhr.setRequestHeader("accept", "application/json");
        xhr.setRequestHeader("accept-language", options.locale);
        xhr.setRequestHeader("x-csrf-token", csrf);

        if (options.onProgress !== undefined) {
            xhr.upload.addEventListener("progress", (e) => {
                if (e.lengthComputable) {
                    options.onProgress!(Math.round((e.loaded / e.total) * 100));
                }
            });
        }

        xhr.addEventListener("load", () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                try {
                    resolve(JSON.parse(xhr.responseText) as ProductImportUploadResponse);
                } catch (err) {
                    reject(err);
                }
            } else {
                let body: unknown;
                try {
                    body = JSON.parse(xhr.responseText);
                } catch {
                    body = xhr.responseText;
                }
                reject(Object.assign(new Error(`upload failed: ${xhr.status}`), { status: xhr.status, body }));
            }
        });
        xhr.addEventListener("error", () => reject(new Error("network error during upload")));
        xhr.addEventListener("abort", () => reject(new Error("upload aborted")));
        options.signal?.addEventListener("abort", () => xhr.abort());

        xhr.send(form);
    });
}

export function getImport(id: number, locale: string, signal?: AbortSignal): Promise<{ data: ProductImportRow }> {
    return apiGet(`products/import/${id}`, { locale, signal });
}

export function previewImport(
    body: { import_id: number; mapping: Record<string, string | null>; update_existing: boolean },
    locale: string,
    shop: string,
    signal?: AbortSignal,
): Promise<{ data: PreviewResult }> {
    return apiMutate("POST", "products/import/preview", { shop, locale, body, signal });
}

export function startImport(
    body: {
        import_id: number;
        mapping: Record<string, string | null>;
        update_existing: boolean;
        save_preset?: boolean;
        preset_name?: string;
        skip_new?: boolean;
        skip_updates?: boolean;
        skip_warning_rows?: boolean;
    },
    locale: string,
    shop: string,
): Promise<{ data: ProductImportRow }> {
    return apiMutate("POST", "products/import/start", { shop, locale, body });
}

export function cancelImport(id: number, locale: string, shop: string): Promise<{ data: ProductImportRow }> {
    return apiMutate("POST", `products/import/${id}/cancel`, { shop, locale });
}

export function listImportErrors(
    id: number,
    locale: string,
    options: { page?: number; limit?: number; severity?: "error" | "warning"; includeResolved?: boolean } = {},
): Promise<{ data: ProductImportErrorRow[]; meta: { page: number; limit: number; total: number; lastPage: number } }> {
    return apiGet(`products/import/${id}/errors`, {
        locale,
        query: {
            page: options.page,
            per_page: options.limit,
            severity: options.severity,
            include_resolved: options.includeResolved,
        },
    });
}

export function retryImportRow(
    importId: number,
    body: { error_id: number; value: string | null },
    locale: string,
    shop: string,
): Promise<{ data: ProductImportErrorRow }> {
    return apiMutate("POST", `products/import/${importId}/retry-row`, { shop, locale, body });
}

export function retryFailedImport(
    importId: number,
    body: { edits: Array<{ error_id: number; value: string | null }> },
    locale: string,
    shop: string,
): Promise<{ data: { queued: number } }> {
    return apiMutate("POST", `products/import/${importId}/retry-failed`, { shop, locale, body });
}

export function rollbackImport(id: number, locale: string, shop: string): Promise<{ data: ProductImportRow }> {
    return apiMutate("POST", `products/import/${id}/rollback`, { shop, locale });
}

export function listImportHistory(
    locale: string,
    options: {
        page?: number;
        limit?: number;
        status?: string;
        userId?: number;
        presetId?: number;
        from?: string;
        to?: string;
    } = {},
): Promise<{ data: ProductImportRow[]; meta: { page: number; limit: number; total: number; lastPage: number } }> {
    return apiGet("products/import/history", {
        locale,
        query: {
            page: options.page,
            per_page: options.limit,
            status: options.status,
            user_id: options.userId,
            preset_id: options.presetId,
            from: options.from,
            to: options.to,
        },
    });
}

export function listImportChanges(
    id: number,
    locale: string,
    options: { sku?: string; page?: number; limit?: number } = {},
): Promise<{ data: ProductImportChangeRow[]; meta: { page: number; limit: number; total: number; lastPage: number } }> {
    return apiGet(`products/import/${id}/changes`, {
        locale,
        query: { sku: options.sku, page: options.page, per_page: options.limit },
    });
}

export interface StreamHandlers {
    onEvent: (event: ProductImportStreamEvent) => void;
    onError?: (event: Event) => void;
    onOpen?: () => void;
}

/**
 * Subscribe to live importer progress via `@adonisjs/transmit-client`. Returns an unsubscriber
 * the caller MUST invoke on unmount — otherwise the subscription leaks across navigations.
 *
 * The shared Transmit instance multiplexes channels over a single SSE connection so opening N
 * import streams in N tabs doesn't open N EventSources per tab. Auth + locale + CSRF flow
 * through the same-origin `/__transmit/*` proxy; the bearer never reaches client JS.
 */
export function streamImport(id: number, handlers: StreamHandlers): () => void {
    const subscription = getTransmit().subscription(`imports/${id}`);
    let alive = true;
    const off = subscription.onMessage<ProductImportStreamEvent>((event) => {
        if (!alive) return;
        handlers.onEvent(event);
        if (event.type === "complete" || event.type === "failed" || event.type === "cancelled" || event.type === "rolled_back") {
            alive = false;
            void subscription.delete();
        }
    });
    void subscription
        .create()
        .then(() => handlers.onOpen?.())
        .catch(() => handlers.onError?.(new Event("subscribe_failed")));
    return () => {
        if (!alive) return;
        alive = false;
        off();
        void subscription.delete();
    };
}

export function importTemplateUrl(): string {
    return adminProxyUrl("products/import/template");
}

export function importErrorReportUrl(id: number): string {
    return adminProxyUrl(`products/import/${id}/errors`, { format: "csv", page: 1, per_page: 10000 });
}
