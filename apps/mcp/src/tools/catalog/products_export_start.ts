import { IMPORT_FIELDS } from "@raayti/shared/import-fields";
import { z } from "zod";

import { adminPath } from "../../conventions/links";
import { toRial } from "../../conventions/money";
import { num, ok, text } from "../common";
import type { ToolDefinition } from "../types";

import { productsFilterInput } from "./products_search";
import { dataOf } from "./shared";

/**
 * `products_export_start` (`docs/mcp.md` §5.3): start a product export job with the products_search
 * filters. The file is downloaded in the dashboard, never returned here; `jobs_get` polls the job.
 * It changes no shop data, so read connections see it (route policy access `read`).
 */

/** The export wizard's column presets (`apps/admin/src/lib/exports/default-columns.ts`). */
const COLUMN_PRESETS = {
    default: [
        "sku",
        "name",
        "type",
        "status",
        "regular_price",
        "sale_price",
        "stock_quantity",
        "stock_status",
        "categories",
        "tags",
        "brand",
        "short_description",
        "description",
        "weight",
        "length",
        "width",
        "height",
        "images",
        "parent_sku",
        "external_url",
    ],
    pricing: ["sku", "name", "regular_price", "sale_price", "stock_quantity"],
    all: IMPORT_FIELDS.map((field) => field.key),
} as const;

const input = z
    .object({
        filter: productsFilterInput.optional().describe("The products_search filters; omit for every product."),
        columns_preset: z
            .enum(["default", "pricing", "all"])
            .optional()
            .describe("default (re-importable), pricing (SKU, name, prices, stock) or all."),
        format: z.enum(["csv"]).optional(),
    })
    .strict();

const output = z.object({
    job: z.string().describe("Pass to jobs_get to follow the export."),
    status: z.string(),
    admin_url: z.string(),
});

type Filter = z.infer<typeof productsFilterInput>;

/** The products_search filters in the exporter's filter vocabulary. */
function exportFilters(filter: Filter | undefined): Record<string, unknown> {
    if (filter === undefined) return {};
    const out: Record<string, unknown> = {};
    if (filter.query !== undefined) out.search = filter.query;
    if (filter.status !== undefined) out.status = filter.status;
    if (filter.category_id !== undefined) out.categories = [filter.category_id];
    if (filter.brand_id !== undefined) out.brands = [filter.brand_id];
    if (filter.tag_id !== undefined) out.tags = [filter.tag_id];
    if (filter.stock_status !== undefined) out.stock_status = [filter.stock_status];
    if (filter.low_stock !== undefined) out.low_stock = filter.low_stock;
    if (filter.price_min !== undefined) out.price_min = toRial(filter.price_min, "filter.price_min");
    if (filter.price_max !== undefined) out.price_max = toRial(filter.price_max, "filter.price_max");
    return out;
}

export const productsExportStart: ToolDefinition<typeof input, typeof output> = {
    name: "products_export_start",
    title: "Start a product export",
    description:
        "Start a product export / خروجی اکسل محصولات (CSV) with the products_search filters. Returns a job handle for jobs_get; the file is downloaded in the dashboard, never in chat.",
    toolset: "catalog",
    access: "read",
    capability: "catalog.manage",
    tier: 0,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.exports.start"],
    async handler(args, ctx) {
        const filters = exportFilters(args.filter);
        const response = await ctx.api.request({
            route: "admin.exports.start",
            method: "POST",
            path: "/api/v1/admin/products/export/start",
            body: {
                ...filters,
                scope: Object.keys(filters).length === 0 ? "all" : "filter",
                columns: [...COLUMN_PRESETS[args.columns_preset ?? "default"]],
                format: args.format ?? "csv",
            },
        });
        const row = dataOf(response.data);
        const id = num(row.id) ?? 0;
        const out = {
            job: `product_export:${id}`,
            status: text(row.status) ?? "queued",
            admin_url: ctx.adminUrl(adminPath("productExports")),
        };
        return ok(
            out,
            `Export ${out.job} started (${out.status}). Follow it with jobs_get; download the file in the dashboard: ${out.admin_url}`,
        );
    },
};
