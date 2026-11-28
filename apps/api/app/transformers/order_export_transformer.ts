import { BaseTransformer } from "@adonisjs/core/transformers";

import type OrderExport from "#models/order_export";

/**
 * Wire shape for one queued orders export. The download token is never part of it — `show`
 * mints a fresh one alongside, the same way the product export endpoint does.
 */
export default class OrderExportTransformer extends BaseTransformer<OrderExport> {
    toObject() {
        const row = this.resource;
        return {
            id: Number(row.id),
            status: row.status,
            locale: row.locale,
            original_filename: row.originalFilename,
            file_size_bytes: Number(row.fileSizeBytes ?? 0),
            total_rows: Number(row.totalRows ?? 0),
            processed_rows: Number(row.processedRows ?? 0),
            is_downloadable: row.isDownloadable,
            download_expires_at: row.downloadExpiresAt?.toISO() ?? null,
            started_at: row.startedAt?.toISO() ?? null,
            finished_at: row.finishedAt?.toISO() ?? null,
            created_at: row.createdAt?.toISO() ?? null,
        };
    }
}
