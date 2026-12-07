import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { ok, requestIdInput, shopOf, shopOutput } from "../common";
import type { ToolDefinition } from "../types";

import { stockRowOf } from "./product_get";
import { idInput, PRODUCTS_PATH, productRefInput, resolveProductId } from "./shared";

/**
 * `inventory_adjust` (`docs/mcp.md` §5.3): set or move stock quantities of a product and its
 * variations in one locked write (`PATCH /products/:id/inventory`). `adjust_by` moves the stored
 * quantity under the API's row lock, so a sale racing the edit is never lost; `reason` lands in the
 * audit row. A relative move is not idempotent, so a retry must carry the first call's `request_id`
 * (the Idempotency-Key base) to replay the stored answer instead of moving the stock twice.
 */

const REASONS = ["recount", "received", "damaged", "returned", "correction"] as const;

const itemInput = z
    .object({
        variation_id: idInput.optional().describe("The variation; omit for the product itself."),
        set: z.number().int().min(0).max(10_000_000).optional().describe("New quantity (counted stock)."),
        adjust_by: z
            .number()
            .int()
            .min(-10_000_000)
            .max(10_000_000)
            .optional()
            .describe("Signed change, e.g. 12 received or -2 damaged."),
        manage_stock: z.boolean().optional().describe("Turn stock tracking on or off."),
    })
    .strict();

const input = z
    .object({
        product: productRefInput,
        items: z.array(itemInput).min(1).max(100),
        reason: z
            .enum(REASONS)
            .describe("Why stock changes: recount (شمارش), received (ورود کالا), damaged, returned, correction."),
        request_id: requestIdInput.describe(
            "Retry key (8–64 chars A-Z a-z 0-9 _ -). adjust_by is not idempotent: pass one, and the same value when retrying after an error, so the move applies once.",
        ),
    })
    .strict();

const side = z.object({ quantity: z.number(), manage_stock: z.boolean(), status: z.string() }).nullable();

const output = z.object({
    items: z.array(z.object({ variation_id: z.number().nullable(), before: side, after: side })),
    admin_url: z.string(),
    shop: shopOutput,
});

type Stock = ReturnType<typeof stockRowOf>;

function sideOf(row: Stock | undefined): z.infer<typeof side> {
    return row === undefined ? null : { quantity: row.quantity, manage_stock: row.manage_stock, status: row.status };
}

export const inventoryAdjust: ToolDefinition<typeof input, typeof output> = {
    name: "inventory_adjust",
    title: "Adjust stock",
    description:
        "Set or adjust stock / تنظیم موجودی انبار of a product or its variations: set a counted quantity or move it by a signed amount, with a reason. Returns each row's quantity before and after.",
    toolset: "catalog",
    access: "write",
    capability: "catalog.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.products.index", "admin.products.inventory", "admin.products.inventory.update"],
    async handler(args, ctx) {
        args.items.forEach((item, index) => {
            if (item.set !== undefined && item.adjust_by !== undefined) {
                throw toolError("INVALID_INPUT", "Give set or adjust_by for an item, not both.", { field: `items.${index}` });
            }
            if (item.set === undefined && item.adjust_by === undefined && item.manage_stock === undefined) {
                throw toolError("INVALID_INPUT", "An item needs set, adjust_by or manage_stock.", { field: `items.${index}` });
            }
        });
        const id = await resolveProductId(ctx, args.product);
        const path = `${PRODUCTS_PATH}/${id}/inventory`;
        const current = await ctx.api.request<{ data?: Array<Record<string, unknown>> }>({
            route: "admin.products.inventory",
            method: "GET",
            path,
        });
        const beforeRows = (current.data?.data ?? []).map(stockRowOf);

        const items = args.items.map((item) => {
            const entry: Record<string, unknown> = { variation_id: item.variation_id ?? null };
            if (item.manage_stock !== undefined) entry.manage_stock = item.manage_stock;
            if (item.set !== undefined) entry.stock_quantity = item.set;
            if (item.adjust_by !== undefined) entry.adjust_by = item.adjust_by;
            return entry;
        });
        const response = await ctx.api.request<{ data?: Array<Record<string, unknown>> }>({
            route: "admin.products.inventory.update",
            method: "PATCH",
            path,
            body: { reason: args.reason, items },
        });
        const afterRows = (response.data?.data ?? []).map(stockRowOf);
        const find = (rows: Stock[], variationId: number | null) => rows.find((row) => row.variation_id === variationId);

        const out = {
            items: args.items.map((item) => {
                const variationId = item.variation_id ?? null;
                return {
                    variation_id: variationId,
                    before: sideOf(find(beforeRows, variationId)),
                    after: sideOf(find(afterRows, variationId)),
                };
            }),
            admin_url: ctx.adminUrl(adminPath("product", { id })),
            shop: shopOf(ctx.grant),
        };
        const lines = out.items.map(
            (item) =>
                `- ${item.variation_id === null ? "product" : `variation ${item.variation_id}`}: ${item.before?.quantity ?? "—"} → ${item.after?.quantity ?? "—"}${item.after ? ` (${item.after.status})` : ""}`,
        );
        return ok(out, [`Stock of product ${id} updated (${args.reason}):`, ...lines, out.admin_url].join("\n"));
    },
};
