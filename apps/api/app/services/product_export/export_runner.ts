import logger from "@adonisjs/core/services/logger";
import { DateTime } from "luxon";

import ProductExport from "#models/product_export";
import { resolveCurrencyConfig } from "#services/currency_config_service";
import { recordExportRows } from "#services/metrics/domain_metrics";
import { publishExportEvent } from "#services/product_export/export_event_bus";
import type { ExportableProduct } from "#services/product_export/export_field_resolver";
import { buildExportQuery, type ExportFilters, withLowStockDefault } from "#services/product_export/export_query_builder";
import { createExportSink, type EmitterOptions } from "#services/product_export/export_row_emitter";
import { mintSignedUrl } from "#services/product_export/export_signed_url";
import {
    type ExportExtension,
    exportFormatOf,
    fileSize,
    gzipExportKey,
    openExportWriter,
} from "#services/product_export/export_storage";
import { notifyExportTerminal } from "#services/product_io_notifier";

/**
 * Top-level orchestrator for an export run. Same shape as `import_runner.ts`:
 *
 *   1. Set status = "running", publish `reading_products` with the total row count.
 *   2. Open a writable stream to `storage/exports/{id}-export.csv` (or `.xlsx` / `.json`).
 *   3. Iterate the matched products via Lucid `.paginate` chunks of 50, preloading the
 *      relations the field resolver needs (translations + categories + tags + brand +
 *      images + optionally variations).
 *   4. Per chunk: check cancellation flag, emit one row per product (+ one per variation when
 *      `include_variations`), update DB counters, publish `chunk_complete`.
 *   5. Close stream. Compress (gzip) when size > 5 MB (or per the operator's choice). XLSX is
 *      already a zip, so `auto` never gzips it; only an explicit `always` does.
 *   6. Mint the signed download URL, persist the hash + expiry on the row, publish `complete`.
 *
 * The function is fire-and-forget from the controller's POV (`void runExport(...).catch(...)`),
 * so it returns once the run terminates. Any unhandled exception is caught at the top, written
 * to the row's `exception` column, and surfaced as a terminal `failed` event.
 */

const CHUNK_SIZE = 50;
const DOWNLOAD_TTL_MS = 24 * 60 * 60 * 1000;
const COMPRESS_THRESHOLD_BYTES = 5 * 1024 * 1024;

export interface RunExportOptions {
    exportId: number;
    locale: string;
}

export async function runExport(opts: RunExportOptions): Promise<void> {
    const row = await ProductExport.find(opts.exportId);
    if (row === null) {
        logger.warn({ exportId: opts.exportId }, "runExport: export row missing — abort");
        return;
    }

    const runStartedAt = Date.now();
    try {
        row.status = "running";
        row.startedAt = DateTime.utc();
        await row.save();

        const filters = await withLowStockDefault((row.filters ?? {}) as ExportFilters);
        const columns = row.columns ?? [];
        const formatOptions = (row.formatOptions ?? {}) as Partial<EmitterOptions> & {
            include_variations?: boolean;
            compress?: "auto" | "always" | "never";
        };

        const includeVariations = filters.has_variations === true || formatOptions.include_variations === true;
        const format = exportFormatOf(formatOptions);
        const extension: ExportExtension = `.${format}`;

        const countPaginator = await buildExportQuery(filters).paginate(1, 1);
        const totalProducts = countPaginator.total;

        row.totalRows = totalProducts;
        await row.save();

        publishExportEvent({
            type: "reading_products",
            exportId: opts.exportId,
            at: new Date().toISOString(),
            payload: { total_products: totalProducts },
        });

        const writer = await openExportWriter(opts.exportId, extension);
        const filename = `products-${opts.exportId}-${Date.now()}${extension}`;
        row.originalFilename = filename;
        /**
         * `row.filePath` stores the Drive **key** going forward, never an absolute path. The
         * download endpoint passes it back through `drive.use("exports").getStream(key)` so the
         * actual file location stays opaque (swap to S3/R2 with a config-only change).
         */
        row.filePath = writer.key;
        await row.save();

        const baseRatio = (await resolveCurrencyConfig()).baseRatio;
        const emitterOptions = normalizeEmitterOptions(formatOptions, baseRatio);
        const sink = createExportSink(columns, emitterOptions, writer.stream, {
            rightToLeft: opts.locale === "fa" || emitterOptions.header_language === "fa",
        });
        sink.writeHeader();

        let processed = 0;
        let page = 1;
        const perPage = CHUNK_SIZE;

        for (;;) {
            if (await isCancellationRequested(opts.exportId)) {
                await sink.abort();
                row.status = "cancelled";
                row.finishedAt = DateTime.utc();
                await row.save();
                publishExportEvent({
                    type: "cancelled",
                    exportId: opts.exportId,
                    at: new Date().toISOString(),
                });
                return;
            }

            const query = buildExportQuery(filters)
                .preload("translations")
                .preload("images")
                .preload("categories", (sub) => sub.preload("translations"))
                .preload("tags", (sub) => sub.preload("translations"))
                .preload("brands", (sub) => sub.preload("translations"));

            if (includeVariations) {
                query.preload("variations");
            }

            const paginator = await query.orderBy("id", "asc").paginate(page, perPage);
            const products = paginator.all();
            if (products.length === 0) break;

            publishExportEvent({
                type: "chunk_start",
                exportId: opts.exportId,
                at: new Date().toISOString(),
                payload: { offset: processed, size: products.length },
            });

            let chunkRows = 0;
            for (const product of products) {
                const loose = product as unknown as Record<string, unknown>;
                sink.appendRow(toExportable(loose, opts.locale));
                processed++;
                chunkRows++;
                if (includeVariations && Array.isArray(loose.variations)) {
                    for (const variation of loose.variations as Array<Record<string, unknown>>) {
                        sink.appendRow(toExportableVariation(loose, variation));
                        chunkRows++;
                    }
                }
            }

            row.processedRows = processed;
            await row.save();
            recordExportRows("processed", chunkRows);

            publishExportEvent({
                type: "chunk_complete",
                exportId: opts.exportId,
                at: new Date().toISOString(),
                payload: { processed, total: totalProducts },
            });

            if (paginator.currentPage >= paginator.lastPage) break;
            page++;
        }

        await sink.finish();
        /**
         * `uploadDone` resolves once Drive has finished consuming the PassThrough — for the fs
         * driver that means the local file is fully written. Awaiting before checking size
         * avoids the classic "zero-byte stat" race.
         */
        await writer.uploadDone;

        let finalKey = writer.key;
        const rawSize = await fileSize(finalKey);
        const wantCompress = decideCompress(formatOptions.compress ?? "auto", rawSize, format === "xlsx");
        if (wantCompress) {
            publishExportEvent({
                type: "compressing",
                exportId: opts.exportId,
                at: new Date().toISOString(),
            });
            finalKey = await gzipExportKey(finalKey);
            row.compressed = true;
        }
        row.filePath = finalKey;
        row.fileSizeBytes = wantCompress ? await fileSize(finalKey) : rawSize;

        const expiresAt = Date.now() + DOWNLOAD_TTL_MS;
        const signed = mintSignedUrl({ userId: Number(row.userId), exportId: Number(row.id), expiresAt });
        row.downloadTokenHash = signed.hash;
        row.downloadExpiresAt = DateTime.fromMillis(expiresAt);

        row.status = "completed";
        row.finishedAt = DateTime.utc();
        await row.save();

        publishExportEvent({
            type: "complete",
            exportId: opts.exportId,
            at: new Date().toISOString(),
            payload: {
                file_size: row.fileSizeBytes,
                row_count: processed,
                compressed: wantCompress,
                token: signed.token,
            },
        });
        await notifyExportTerminal({ row, status: "completed", durationMs: Date.now() - runStartedAt });
    } catch (err) {
        logger.error({ err, exportId: opts.exportId }, "runExport: unhandled exception");
        const message = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
        row.status = "failed";
        row.finishedAt = DateTime.utc();
        row.exception = message;
        await row.save();
        publishExportEvent({
            type: "failed",
            exportId: opts.exportId,
            at: new Date().toISOString(),
            payload: { message },
        });
        await notifyExportTerminal({
            row,
            status: "failed",
            durationMs: Date.now() - runStartedAt,
            failureMessage: message,
        });
    }
}

function normalizeEmitterOptions(opts: Partial<EmitterOptions> & Record<string, unknown>, baseRatio: number): EmitterOptions {
    return {
        base_ratio: baseRatio,
        format: exportFormatOf(opts),
        delimiter: (opts.delimiter as EmitterOptions["delimiter"] | undefined) ?? ",",
        enclosure: (opts.enclosure as string | undefined) ?? '"',
        encoding: (opts.encoding as EmitterOptions["encoding"] | undefined) ?? "utf-8-bom",
        line_ending: (opts.line_ending as EmitterOptions["line_ending"] | undefined) ?? "\n",
        header_language: (opts.header_language as "en" | "fa" | undefined) ?? "en",
        digit_style: (opts.digit_style as "ascii" | "persian" | undefined) ?? "ascii",
        date_format: (opts.date_format as "iso" | "jalali" | "ddmmyyyy" | undefined) ?? "iso",
        money_format: (opts.money_format as "minor" | "major" | undefined) ?? "major",
    };
}

function decideCompress(mode: "auto" | "always" | "never", rawSize: number, alreadyZipped: boolean): boolean {
    if (mode === "always") return true;
    if (mode === "never" || alreadyZipped) return false;
    return rawSize > COMPRESS_THRESHOLD_BYTES;
}

async function isCancellationRequested(exportId: number): Promise<boolean> {
    const row = await ProductExport.find(exportId);
    return row !== null && row.cancellationRequestedAt !== null && row.cancellationRequestedAt !== undefined;
}

/**
 * Project a Lucid `Product` into the flat shape the field resolver consumes. Picks the active
 * locale's translation for `name`/`description`/`short_description`/`slug`, joins category paths
 * into `"A > B"` strings, and so on. Keeps the resolver pure (no Lucid types crossing the
 * boundary).
 */
function toExportable(product: Record<string, unknown>, locale: string): ExportableProduct {
    const translations = (product.translations ?? []) as Array<Record<string, unknown>>;
    const active =
        translations.find((t) => t.locale === locale) ?? translations.find((t) => t.locale === "en") ?? translations[0] ?? {};
    const categories = ((product.categories ?? []) as Array<Record<string, unknown>>).map((c) => {
        const ts = (c.translations ?? []) as Array<Record<string, unknown>>;
        const trans = ts.find((t) => t.locale === locale) ?? ts[0];
        return (trans?.name as string | undefined) ?? "";
    });
    const tags = ((product.tags ?? []) as Array<Record<string, unknown>>).map((t) => {
        const ts = (t.translations ?? []) as Array<Record<string, unknown>>;
        const trans = ts.find((tr) => tr.locale === locale) ?? ts[0];
        return (trans?.name as string | undefined) ?? "";
    });
    const brand = ((product.brands ?? []) as Array<Record<string, unknown>>)[0];
    const brandName = brand
        ? (() => {
              const ts = (brand.translations ?? []) as Array<Record<string, unknown>>;
              const trans = ts.find((tr) => tr.locale === locale) ?? ts[0];
              return (trans?.name as string | undefined) ?? null;
          })()
        : null;
    const images = ((product.images ?? []) as Array<Record<string, unknown>>).map((img) => (img.url as string | undefined) ?? "");

    return {
        id: product.id as number | bigint,
        sku: product.sku as string | null | undefined,
        name: active.name as string | undefined,
        slug: active.slug as string | undefined,
        description: active.description as string | undefined,
        short_description: active.shortDescription as string | undefined,
        type: product.type,
        status: product.status,
        visibility: product.catalogVisibility,
        featured: product.featured,
        regular_price: product.regularPrice,
        sale_price: product.salePrice,
        sale_price_start: product.saleStartsAt,
        sale_price_end: product.saleEndsAt,
        tax_status: product.taxStatus,
        weight_grams: product.weightGrams,
        length_mm: product.lengthMm,
        width_mm: product.widthMm,
        height_mm: product.heightMm,
        sold_individually: product.soldIndividually,
        allow_reviews: product.reviewsAllowed,
        external_url: product.externalUrl,
        menu_order: product.menuOrder,
        categories,
        tags,
        brand: brandName,
        images,
        meta: (product.attributes as Record<string, unknown> | undefined) ?? {},
    };
}

function toExportableVariation(parent: Record<string, unknown>, variation: Record<string, unknown>): ExportableProduct {
    return {
        id: variation.id as number | bigint,
        sku: variation.sku as string | null | undefined,
        parent_sku: parent.sku as string | null | undefined,
        type: "variation",
        status: parent.status,
        regular_price: variation.regularPrice,
        sale_price: variation.salePrice,
    };
}
