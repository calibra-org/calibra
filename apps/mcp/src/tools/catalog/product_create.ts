import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyInput, moneyOutput, toRial } from "../../conventions/money";
import { conventionsOf, num, ok, requestIdInput, shopOf, shopOutput, text } from "../common";
import type { ToolDefinition } from "../types";

import { dataOf, idInput, PRODUCT_LOCALE, PRODUCTS_PATH } from "./shared";

/**
 * `product_create` (`docs/mcp.md` §5.3): a new product, a draft unless told otherwise. Text goes into
 * the Persian translation; the API refuses contact details and outside links in it (DLP). Stock is
 * set through the inventory route after the product exists (the product validators carry no stock).
 */

const input = z
    .object({
        name: z.string().trim().min(1).max(300).describe("Product name in Persian (نام محصول)."),
        type: z.enum(["simple", "variable"]).optional().describe("Default simple; variable products get variations later."),
        status: z.enum(["draft", "publish"]).optional().describe("Default draft (پیش‌نویس)."),
        price: moneyInput.optional().describe("Regular price; unit required."),
        sale_price: moneyInput.optional().describe("Sale price; unit required."),
        sku: z.string().trim().min(1).max(100).optional(),
        description_html: z.string().max(20_000).optional().describe("Long description (HTML)."),
        short_description: z.string().max(2_000).optional(),
        category_ids: z.array(idInput).max(50).optional(),
        brand_id: idInput.optional(),
        tag_ids: z.array(idInput).max(50).optional(),
        image_media_ids: z.array(idInput).max(30).optional().describe("Media ids; the first is the main image."),
        stock: z
            .object({
                manage: z.boolean().describe("Track stock quantity."),
                quantity: z.number().int().min(0).max(10_000_000).optional(),
            })
            .strict()
            .optional(),
        weight_grams: z.number().int().min(0).max(10_000_000).optional(),
        request_id: requestIdInput,
    })
    .strict();

const output = z.object({
    product: z.object({ id: z.number(), name: z.string(), status: z.string(), price: moneyOutput.nullable() }),
    stock_set: z.boolean(),
    admin_url: z.string(),
    shop: shopOutput,
});

export const productCreate: ToolDefinition<typeof input, typeof output> = {
    name: "product_create",
    title: "Create a product",
    description:
        "Create a product / افزودن محصول, a draft by default: Persian name, prices (unit required), SKU, descriptions, categories, brand, tags, images and stock. Pass request_id and reuse it when retrying.",
    toolset: "catalog",
    access: "write",
    capability: "catalog.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.products.store", "admin.products.inventory.update"],
    async handler(args, ctx) {
        if (args.stock?.quantity !== undefined && !args.stock.manage) {
            throw toolError("INVALID_INPUT", "A quantity needs stock tracking.", {
                field: "stock.quantity",
                fix: "Set stock.manage to true.",
            });
        }
        const context = await conventionsOf(ctx);
        const translation: Record<string, unknown> = { locale: PRODUCT_LOCALE, name: args.name };
        if (args.description_html !== undefined) translation.description = args.description_html;
        if (args.short_description !== undefined) translation.short_description = args.short_description;
        const body: Record<string, unknown> = {
            type: args.type ?? "simple",
            status: args.status ?? "draft",
            translations: [translation],
        };
        if (args.price !== undefined) body.regular_price = toRial(args.price, "price");
        if (args.sale_price !== undefined) body.sale_price = toRial(args.sale_price, "sale_price");
        if (args.sku !== undefined) body.sku = args.sku;
        if (args.category_ids !== undefined) body.category_ids = args.category_ids;
        if (args.brand_id !== undefined) body.brand_ids = [args.brand_id];
        if (args.tag_ids !== undefined) body.tag_ids = args.tag_ids;
        if (args.image_media_ids !== undefined) body.image_media_ids = args.image_media_ids;
        if (args.weight_grams !== undefined) body.weight_grams = args.weight_grams;

        const created = await ctx.api.request({ route: "admin.products.store", method: "POST", path: PRODUCTS_PATH, body });
        const row = dataOf(created.data);
        const id = num(row.id) ?? 0;

        let stockSet = false;
        if (args.stock !== undefined) {
            const item: Record<string, unknown> = { variation_id: null, manage_stock: args.stock.manage };
            if (args.stock.quantity !== undefined) item.stock_quantity = args.stock.quantity;
            await ctx.api.request({
                route: "admin.products.inventory.update",
                method: "PATCH",
                path: `${PRODUCTS_PATH}/${id}/inventory`,
                body: { items: [item] },
                operationIndex: 1,
            });
            stockSet = true;
        }

        const out = {
            product: {
                id,
                name: text(row.name) ?? args.name,
                status: text(row.status) ?? args.status ?? "draft",
                price: maybeMoneyOut(num(row.regular_price), context.money),
            },
            stock_set: stockSet,
            admin_url: ctx.adminUrl(adminPath("product", { id })),
            shop: shopOf(ctx.grant),
        };
        return ok(
            out,
            `Created product ${id} «${out.product.name}» as ${out.product.status}, price ${out.product.price?.display ?? "not set"}${stockSet ? ", stock set" : ""}.\n${out.admin_url}`,
        );
    },
};
