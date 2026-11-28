import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import drive from "@adonisjs/drive/services/main";
import { DateTime } from "luxon";

import { ownOrderExport } from "#abilities/main";
import RunOrderExportJob from "#jobs/run_order_export_job";
import OrderExport from "#models/order_export";
import { recordAudit } from "#services/admin_audit_log_service";
import { ORDER_EXPORT_DOWNLOAD_PURPOSE } from "#services/order_export/order_export_runner";
import { ORDER_CSV_COLUMNS, orderToCsvRow, toCsvLines, UTF8_BOM } from "#services/order_export/orders_csv";
import {
    exportFingerprint,
    fetchOrdersExportPage,
    orderExportSettings,
    type OrdersExportQuery,
    toStoredQuery,
} from "#services/order_export/orders_export_query";
import { mintSignedUrl, verifySignedUrl } from "#services/product_export/export_signed_url";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import env from "#start/env";
import { resource } from "#transformers/api_envelope";
import OrderExportTransformer from "#transformers/order_export_transformer";
import { adminOrderListValidator } from "#validators/admin/order_validator";
import { downloadExportValidator } from "#validators/admin/product_export_validator";

/** Error code the panel keys on to switch from the synchronous download to a queued export. */
export const EXPORT_QUEUE_REQUIRED = "E_EXPORT_QUEUE_REQUIRED";

/**
 * An in-flight row older than this is an abandoned run: the job times out after 1h, and a worker
 * that dies mid-run rolls its transaction back to `queued` with no retry. Left alone, such a row
 * would also hold the in-flight unique index, so the operator could never export that view again.
 */
export const STALE_IN_FLIGHT_MS = 2 * 60 * 60 * 1000;

/**
 * Orders CSV export. Two paths over the same query grammar (`filter[]` / `filterOr[]` / `sort[]`
 * + `q`, `trashed`, `country` — exactly the list endpoint's) and the same CSV format:
 *
 *  - `GET /orders/export` streams the file synchronously when the filtered set is at most
 *    {@link orderExportSettings.syncMaxRows}; above it, it answers 409 `E_EXPORT_QUEUE_REQUIRED`
 *    with the match count and does nothing else (a GET never enqueues work).
 *  - `POST /orders/exports` queues a background job ({@link RunOrderExportJob}), idempotent per
 *    operator + query + locale while a run is in flight. Progress streams on Transmit
 *    `order-exports/:id`; `GET /orders/exports/:id` + `/download` serve the finished file.
 */
export default class AdminOrderExportsController {
    async csv(ctx: HttpContext) {
        const payload = (await ctx.request.validateUsing(adminOrderListValidator)) as OrdersExportQuery;
        const statusLabel = (status: string) => ctx.i18n.t(`messages.order.status.${status}`, {}, status);

        const first = await fetchOrdersExportPage(payload, 1);
        if (first.total > orderExportSettings.syncMaxRows) {
            return ctx.response.status(409).json({
                errors: [
                    {
                        message: "too many orders for a direct download — queue a background export",
                        code: EXPORT_QUEUE_REQUIRED,
                        total: first.total,
                        sync_max_rows: orderExportSettings.syncMaxRows,
                    },
                ],
            });
        }

        const rows = first.orders.map((order) => orderToCsvRow(order, statusLabel));
        for (let page = 2; page <= first.lastPage; page++) {
            const next = await fetchOrdersExportPage(payload, page);
            if (next.orders.length === 0) break;
            for (const order of next.orders) rows.push(orderToCsvRow(order, statusLabel));
        }

        await recordAudit({
            ctx,
            action: "orders.exported",
            entityKind: "order",
            entityId: null,
            payload: { rows: rows.length, total: first.total, filter: payload.filter ?? [], q: payload.q ?? null },
        });

        const stamp = DateTime.utc().toFormat("yyyyLLdd-HHmm");
        ctx.response.header("Content-Type", "text/csv; charset=utf-8");
        ctx.response.header("Content-Disposition", `attachment; filename="orders-${stamp}.csv"`);
        ctx.response.header("X-Export-Total", String(first.total));
        return UTF8_BOM + toCsvLines(ORDER_CSV_COLUMNS, rows);
    }

    /**
     * `POST /orders/exports` — queue a background export of the current view. A second request for
     * the same view + locale while the first is still queued/running returns that row (200)
     * instead of a duplicate (202); the partial unique index backs this up under a race.
     */
    async start(ctx: HttpContext) {
        const payload = (await ctx.request.validateUsing(adminOrderListValidator)) as OrdersExportQuery;
        const userId = Number(ctx.auth.user!.id);
        const locale = ctx.i18n.locale;
        const stored = toStoredQuery(payload);
        const fingerprint = exportFingerprint(stored, locale);

        const inFlight = () =>
            OrderExport.query()
                .where("user_id", userId)
                .where("fingerprint", fingerprint)
                .whereIn("status", ["queued", "running"])
                .first();

        await failAbandonedExports(userId);
        const existing = await inFlight();
        if (existing !== null) return resource(OrderExportTransformer.transform(existing));

        let row: OrderExport;
        try {
            /** SAVEPOINT so a lost race on the unique index can't abort the request transaction. */
            row = await currentTrx().transaction(async (savepoint) => {
                const created = new OrderExport();
                created.useTransaction(savepoint);
                created.userId = userId;
                created.status = "queued";
                created.query = stored;
                created.locale = locale;
                created.fingerprint = fingerprint;
                await created.save();
                return created;
            });
        } catch (err) {
            const raced = (err as { code?: string }).code === "23505" ? await inFlight() : null;
            if (raced === null) throw err;
            return resource(OrderExportTransformer.transform(raced));
        }

        await recordAudit({
            ctx,
            action: "orders.export_queued",
            entityKind: "order_export",
            entityId: Number(row.id),
            payload: { filter: payload.filter ?? [], q: payload.q ?? null },
        });

        await dispatchAfterCommit(Number(row.id));
        /** Re-read on the request transaction: with the inline driver the job has already finished. */
        const fresh = await OrderExport.findOrFail(row.id);

        ctx.response.status(202);
        return resource(OrderExportTransformer.transform(fresh));
    }

    /**
     * `GET /orders/exports/:id` — the row (polling fallback for the Transmit stream). When the file
     * is downloadable, also mints a fresh signed token (rolling hash, like product exports) so a
     * panel that missed the `complete` event can still offer the download.
     */
    async show(ctx: HttpContext) {
        const row = await findOwned(ctx);
        let token: string | null = null;
        if (row.isDownloadable) {
            const minted = mintSignedUrl(
                { userId: Number(row.userId), exportId: Number(row.id), expiresAt: row.downloadExpiresAt!.toMillis() },
                ORDER_EXPORT_DOWNLOAD_PURPOSE,
            );
            row.downloadTokenHash = minted.hash;
            await row.save();
            token = minted.token;
        }
        const envelope = await resource(OrderExportTransformer.transform(row));
        return { ...envelope, download_token: token };
    }

    /** `GET /orders/exports/:id/download?token=…` — streams the finished CSV when the token verifies. */
    async download(ctx: HttpContext) {
        const row = await findOwned(ctx);
        const { token } = await downloadExportValidator.validate(ctx.request.qs());
        if (!row.isDownloadable || row.downloadTokenHash === null) {
            return ctx.response.status(410).json({ errors: [{ message: "file no longer available", code: "E_GONE" }] });
        }
        const verified = verifySignedUrl(
            { userId: Number(row.userId), exportId: Number(row.id), expiresAt: row.downloadExpiresAt!.toMillis() },
            token,
            row.downloadTokenHash,
            ORDER_EXPORT_DOWNLOAD_PURPOSE,
        );
        if (!verified) {
            return ctx.response.status(403).json({ errors: [{ message: "invalid or expired token", code: "E_FORBIDDEN" }] });
        }
        ctx.response.header("content-type", "text/csv; charset=utf-8");
        ctx.response.header("content-length", String(row.fileSizeBytes));
        ctx.response.header("content-disposition", `attachment; filename="${row.originalFilename}"`);
        ctx.response.stream(await drive.use("exports").getStream(row.filePath!));
    }
}

/**
 * Loads an export of the current shop (explicit tenant predicate on top of RLS) and authorizes
 * the caller as its owner. Another shop's id is a 404, another admin's export a 403.
 */
async function findOwned(ctx: HttpContext): Promise<OrderExport> {
    await failAbandonedExports(Number(ctx.auth.user!.id));
    const row = await OrderExport.query()
        .where("id", Number(ctx.params.id) || 0)
        .where("tenant_id", String(currentTenantId()))
        .firstOrFail();
    await ctx.bouncer.authorize(ownOrderExport, row);
    return row;
}

/**
 * Marks the operator's abandoned in-flight exports (see {@link STALE_IN_FLIGHT_MS}) `failed`.
 * `SKIP LOCKED` leaves any row a live job still holds alone, so this never waits on a running export.
 */
async function failAbandonedExports(userId: number): Promise<void> {
    const cutoff = DateTime.utc().minus({ milliseconds: STALE_IN_FLIGHT_MS });
    const stale = await OrderExport.query()
        .where("user_id", userId)
        .whereIn("status", ["queued", "running"])
        .where("created_at", "<", cutoff.toISO()!)
        .forUpdate()
        .skipLocked()
        .select("id");
    if (stale.length === 0) return;
    await OrderExport.query()
        .whereIn(
            "id",
            stale.map((row) => Number(row.id)),
        )
        .update({ status: "failed", finished_at: DateTime.utc().toISO(), exception: "abandoned: the export job never finished" });
}

/**
 * Hand the row to the queue. With the inline `sync` driver the job runs right here, inside the
 * request's tenant transaction (the row is visible to it). With a real queue the job is enqueued
 * only once the request transaction commits — otherwise a fast worker could look the row up
 * before it exists and skip it.
 */
async function dispatchAfterCommit(exportId: number): Promise<void> {
    const dispatch = () => Promise.resolve(RunOrderExportJob.dispatch({ exportId }));
    if (env.get("QUEUE_DRIVER") === "sync") {
        await dispatch();
        return;
    }
    currentTrx().after("commit", () => {
        dispatch().catch((err: unknown) => logger.error({ err, exportId }, "order export dispatch failed"));
    });
}
