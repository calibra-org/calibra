import type { HttpContext } from "@adonisjs/core/http";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import ProductExport from "#models/product_export";

/**
 * Job status for `jobs_get` (`docs/mcp.md` §4.7, §5.2). Grant requests only (`mcp: "only"`).
 */
export default class AdminMcpJobsController {
    /**
     * `GET /api/v1/admin/mcp/jobs/product-exports/:id` — a product export's status: `{ id, status,
     * progress, row_count, created_at, finished_at }`. Only the connected member's own exports (any
     * other id is 404, like the dashboard's owner-only rule). It never mints or returns a download
     * token and never writes: the file is downloaded in the dashboard.
     */
    async productExport(ctx: HttpContext) {
        const id = Number(ctx.params.id);
        const row = Number.isSafeInteger(id) && id > 0 ? await ProductExport.find(id) : null;
        if (!row || Number(row.userId) !== Number(ctx.auth.getUserOrFail().id)) {
            throw new ResourceNotFoundException(
                ctx.i18n.t("messages.errors.not_found", { resource: "Export" }, "Export not found."),
            );
        }
        return { data: productExportStatus(row) };
    }
}

/** The status-only view of a product export (no file path, no token, no filters). */
export function productExportStatus(row: ProductExport) {
    const total = Number(row.totalRows ?? 0);
    const processed = Number(row.processedRows ?? 0);
    return {
        id: Number(row.id),
        status: String(row.status),
        progress: exportProgress(String(row.status), processed, total),
        row_count: total > 0 ? total : processed,
        created_at: row.createdAt.toUTC().toISO()!,
        finished_at: row.finishedAt?.toUTC().toISO() ?? null,
    };
}

/** `0…1`: done jobs are `1`, others the processed share of the counted rows (`0` before counting). */
function exportProgress(status: string, processed: number, total: number): number {
    if (status === "completed" || status === "completed_with_errors") return 1;
    if (total <= 0) return 0;
    return Math.min(1, Math.round((processed / total) * 1000) / 1000);
}
