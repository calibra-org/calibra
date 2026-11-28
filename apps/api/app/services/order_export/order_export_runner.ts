import logger from "@adonisjs/core/services/logger";
import i18nManager from "@adonisjs/i18n/services/main";
import transmit from "@adonisjs/transmit/services/main";
import { DateTime } from "luxon";

import OrderExport from "#models/order_export";
import { notifyAdmins } from "#services/notifications/admin_notifier";
import { csvHeaderLine, csvRowLine, ORDER_CSV_COLUMNS, orderToCsvRow, UTF8_BOM } from "#services/order_export/orders_csv";
import { fetchOrdersExportPage, fromStoredQuery } from "#services/order_export/orders_export_query";
import { mintSignedUrl } from "#services/product_export/export_signed_url";
import { fileSize, openExportWriterAt } from "#services/product_export/export_storage";

/** Signed-download window, matching product exports. */
const DOWNLOAD_TTL_MS = 24 * 60 * 60 * 1000;

/** Verifier purpose for order export download tokens (see `mintSignedUrl`). */
export const ORDER_EXPORT_DOWNLOAD_PURPOSE = "order_export_download";

export type OrderExportEventType = "started" | "progress" | "complete" | "failed";

/**
 * Progress event broadcast on `order-exports/${exportId}` (authorized in `start/transmit.ts`).
 * The row is the source of truth; the stream is the accelerator — same contract as product exports.
 */
export interface OrderExportEvent {
    type: OrderExportEventType;
    exportId: number;
    at: string;
    payload?: Record<string, unknown>;
}

export function orderExportChannel(exportId: number | bigint): string {
    return `order-exports/${exportId}`;
}

function publish(exportId: number, type: OrderExportEventType, payload?: Record<string, unknown>): void {
    const event: OrderExportEvent = { type, exportId, at: new Date().toISOString(), payload };
    /** See `product_import/event_bus.ts` for the `as never` rationale. */
    transmit.broadcast(orderExportChannel(exportId), event as never);
}

/** Drive key for an order export file — prefixed so ids never collide with product export keys. */
export function orderExportKey(exportId: number | bigint): string {
    return `orders-${exportId}-export.csv`;
}

export interface RunOrderExportOptions {
    exportId: number;
}

/**
 * Walks the stored TableView query page by page and streams the CSV to the `exports` Drive disk
 * in the exact format of the synchronous download (UTF-8 BOM, CRLF, localized statuses, formula
 * guard — the same `orders_csv` helpers).
 *
 * Idempotent: the row is claimed with `FOR UPDATE SKIP LOCKED` and only a `queued` row runs, so a
 * redelivered job (worker crash, double dispatch) either finds the row locked by the live run or
 * already past `queued`, and exits without writing a second file or a second notification.
 */
export async function runOrderExport(opts: RunOrderExportOptions): Promise<void> {
    const row = await OrderExport.query().where("id", opts.exportId).forUpdate().skipLocked().first();
    if (row === null) {
        logger.info({ exportId: opts.exportId }, "runOrderExport: row missing or claimed by another run — skip");
        return;
    }
    if (row.status !== "queued") {
        logger.info({ exportId: opts.exportId, status: row.status }, "runOrderExport: row already processed — skip");
        return;
    }

    const exportId = Number(row.id);
    try {
        row.status = "running";
        row.startedAt = DateTime.utc();
        await row.save();

        const query = fromStoredQuery(row.query);
        const i18n = i18nManager.locale(row.locale);
        const statusLabel = (status: string) => i18n.t(`messages.order.status.${status}`, {}, status);

        const first = await fetchOrdersExportPage(query, 1);
        row.totalRows = first.total;
        await row.save();
        publish(exportId, "started", { total: first.total });

        const writer = await openExportWriterAt(orderExportKey(exportId));
        row.filePath = writer.key;
        row.originalFilename = `orders-${DateTime.utc().toFormat("yyyyLLdd-HHmm")}.csv`;
        writer.stream.write(UTF8_BOM + csvHeaderLine(ORDER_CSV_COLUMNS));

        let processed = 0;
        let page = first;
        for (let pageNumber = 1; ; pageNumber++) {
            if (pageNumber > 1) page = await fetchOrdersExportPage(query, pageNumber);
            for (const order of page.orders) {
                writer.stream.write(csvRowLine(ORDER_CSV_COLUMNS, orderToCsvRow(order, statusLabel)));
                processed++;
            }
            row.processedRows = processed;
            await row.save();
            publish(exportId, "progress", { processed, total: row.totalRows });
            if (pageNumber >= page.lastPage || page.orders.length === 0) break;
        }

        writer.stream.end();
        await writer.uploadDone;
        row.fileSizeBytes = await fileSize(writer.key);

        const expiresAt = Date.now() + DOWNLOAD_TTL_MS;
        const signed = mintSignedUrl({ userId: Number(row.userId), exportId, expiresAt }, ORDER_EXPORT_DOWNLOAD_PURPOSE);
        row.downloadTokenHash = signed.hash;
        row.downloadExpiresAt = DateTime.fromMillis(expiresAt);
        row.status = "completed";
        row.finishedAt = DateTime.utc();
        await row.save();

        publish(exportId, "complete", { row_count: processed, file_size: Number(row.fileSizeBytes), token: signed.token });
        await notifyAdmins({
            type: "export.finished",
            titleKey: "notifications.order_export_finished.title",
            bodyKey: "notifications.order_export_finished.body",
            params: { rows: processed },
            entityKind: "order_export",
            entityId: row.id,
            userIds: [row.userId],
        });
    } catch (err) {
        logger.error({ err, exportId }, "runOrderExport: unhandled exception");
        const message = err instanceof Error ? err.message : String(err);
        row.status = "failed";
        row.finishedAt = DateTime.utc();
        row.exception = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : message;
        await row.save();
        publish(exportId, "failed", { message });
        await notifyAdmins({
            type: "export.finished",
            titleKey: "notifications.order_export_failed.title",
            bodyKey: "notifications.order_export_failed.body",
            entityKind: "order_export",
            entityId: row.id,
            userIds: [row.userId],
        });
    }
}
