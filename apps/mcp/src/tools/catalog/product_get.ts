import { z } from "zod";

import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOut, moneyOutput } from "../../conventions/money";
import { clip } from "../../conventions/text";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import {
    fetchProduct,
    htmlToText,
    idsOf,
    namesOf,
    PRODUCTS_PATH,
    productRefInput,
    resolveProductId,
    translationOf,
} from "./shared";

/**
 * `product_get` (`docs/mcp.md` §5.3): one product in full: prices, sale window, stock, taxonomy,
 * attributes and images, with variations, the inventory rows, 30-day sales and the description on
 * request. `updated_at` is opaque: pass it back to `product_update` to refuse a stale edit.
 */

const INCLUDES = ["variations", "inventory", "performance", "description"] as const;

const input = z
    .object({
        product: productRefInput,
        include: z
            .array(z.enum(INCLUDES))
            .max(INCLUDES.length)
            .optional()
            .describe("Extra parts: variations (تنوع‌ها), inventory (موجودی), performance (فروش ۳۰ روز), description (توضیحات)."),
    })
    .strict();

const taxonomy = z.array(z.object({ id: z.number(), name: z.string() }));

const stockRow = z.object({
    variation_id: z.number().nullable(),
    quantity: z.number(),
    manage_stock: z.boolean(),
    status: z.string(),
    backorders: z.string(),
    low_stock_threshold: z.number().nullable(),
});

const variation = z.object({
    id: z.number(),
    sku: z.string().nullable(),
    status: z.string(),
    price: moneyOutput.nullable(),
    sale_price: moneyOutput.nullable(),
    effective_price: moneyOutput.nullable(),
    attributes: z.array(z.object({ attribute_id: z.number(), term_id: z.number().nullable() })),
});

const output = z.object({
    id: z.number(),
    name: z.string(),
    slug: z.string().nullable(),
    type: z.string(),
    status: z.string(),
    sku: z.string().nullable(),
    price: moneyOutput.nullable(),
    sale_price: moneyOutput.nullable(),
    effective_price: moneyOutput.nullable(),
    on_sale: z.boolean(),
    sale_window: z.object({ from: dateOutput.nullable(), to: dateOutput.nullable() }),
    stock: z.object({ status: z.string().nullable(), quantity: z.number().optional(), managed: z.boolean() }),
    categories: taxonomy,
    brands: taxonomy,
    tags: taxonomy,
    attributes: z.array(z.object({ attribute_id: z.number(), term_ids: z.array(z.number()), used_for_variation: z.boolean() })),
    images: z.array(z.object({ media_id: z.number(), url: z.string().nullable() })),
    short_description: z.string().nullable(),
    description: z.string().nullable().optional(),
    weight_grams: z.number().nullable(),
    trashed: z.boolean(),
    variations: z.array(variation).optional(),
    inventory: z.array(stockRow).optional(),
    performance: z
        .object({ days: z.number(), units: z.number(), orders: z.number(), revenue: moneyOutput })
        .nullable()
        .optional(),
    updated_at: z.string().nullable().describe("Opaque version: pass it to product_update as updated_at."),
    updated: dateOutput.nullable(),
    admin_url: z.string(),
});
type Output = z.infer<typeof output>;
type Row = Record<string, unknown>;

function taxonomyOf(value: unknown): z.infer<typeof taxonomy> {
    const ids = idsOf(value);
    const names = namesOf(value);
    return ids.map((id, index) => ({ id, name: names[index] ?? `#${id}` }));
}

function variationOf(row: Row, context: ShopContext): z.infer<typeof variation> {
    const pins = Array.isArray(row.attribute_pins) ? (row.attribute_pins as Row[]) : [];
    return {
        id: num(row.id) ?? 0,
        sku: text(row.sku),
        status: text(row.status) ?? "unknown",
        price: maybeMoneyOut(num(row.regular_price), context.money),
        sale_price: maybeMoneyOut(num(row.sale_price), context.money),
        effective_price: maybeMoneyOut(num(row.effective_price), context.money),
        attributes: pins.map((pin) => ({ attribute_id: num(pin.attribute_id) ?? 0, term_id: num(pin.term_id) })),
    };
}

/** The inventory rows (`GET /products/:id/inventory`) as the tools show them. */
export function stockRowOf(row: Row): z.infer<typeof stockRow> {
    return {
        variation_id: num(row.variation_id),
        quantity: num(row.stock_quantity) ?? 0,
        manage_stock: row.manage_stock === true,
        status: text(row.stock_status) ?? "instock",
        backorders: text(row.backorders) ?? "no",
        low_stock_threshold: num(row.low_stock_threshold),
    };
}

/** The product detail payload → the tool's product shape (without the optional parts). */
export function productOut(row: Row, context: ShopContext, ctx: ToolContext): Output {
    const id = num(row.id) ?? 0;
    const translation = translationOf(row);
    const inventory = (row.inventory ?? {}) as { total?: unknown; locations?: Row[] };
    const managed = (inventory.locations ?? []).some((location) => location.manage_stock === true);
    const quantity = num(inventory.total);
    const links = Array.isArray(row.attribute_links) ? (row.attribute_links as Row[]) : [];
    const images = Array.isArray(row.images) ? (row.images as Row[]) : [];
    return {
        id,
        name: clip(text(row.name) ?? text(translation?.name) ?? `#${id}`, 300),
        slug: text(row.slug) ?? text(translation?.slug),
        type: text(row.type) ?? "simple",
        status: text(row.status) ?? "unknown",
        sku: text(row.sku),
        price: maybeMoneyOut(num(row.regular_price), context.money),
        sale_price: maybeMoneyOut(num(row.sale_price), context.money),
        effective_price: maybeMoneyOut(num(row.effective_price), context.money),
        on_sale: row.on_sale === true,
        sale_window: {
            from: maybeDateOut(text(row.sale_starts_at), context.timezone),
            to: maybeDateOut(text(row.sale_ends_at), context.timezone),
        },
        stock: {
            status: text(row.stock_status),
            managed,
            ...(managed && quantity !== null ? { quantity } : {}),
        },
        categories: taxonomyOf(row.categories),
        brands: taxonomyOf(row.brands),
        tags: taxonomyOf(row.tags),
        attributes: links.map((link) => ({
            attribute_id: num(link.attribute_id) ?? 0,
            term_ids: Array.isArray(link.term_ids) ? (link.term_ids as unknown[]).map((term) => num(term) ?? 0) : [],
            used_for_variation: link.used_for_variation === true,
        })),
        images: images.map((image) => ({ media_id: num(image.media_id) ?? 0, url: text(image.url) })),
        short_description: text(row.short_description) ?? text(translation?.short_description),
        weight_grams: num(row.weight_grams),
        trashed: text(row.deleted_at) !== null,
        updated_at: text(row.updated_at),
        updated: maybeDateOut(text(row.updated_at), context.timezone),
        admin_url: ctx.adminUrl(adminPath("product", { id })),
    };
}

function summary(out: Output): string {
    const lines = [
        `Product ${out.id} «${out.name}»${out.sku ? ` [${out.sku}]` : ""}: ${out.type}, ${out.status}${out.trashed ? " (in trash)" : ""}.`,
        `Price ${out.price?.display ?? "none"}${out.on_sale && out.effective_price ? `, now ${out.effective_price.display}` : ""}.`,
        `Stock: ${out.stock.status ?? "?"}${out.stock.quantity === undefined ? "" : ` (${out.stock.quantity})`}.`,
    ];
    if (out.categories.length > 0) lines.push(`Categories: ${out.categories.map((entry) => entry.name).join("، ")}.`);
    if (out.variations) lines.push(`${out.variations.length} variation(s).`);
    if (out.performance) {
        lines.push(
            `Last ${out.performance.days} days: ${out.performance.units} sold in ${out.performance.orders} order(s), ${out.performance.revenue.display}.`,
        );
    }
    lines.push(out.admin_url);
    return lines.join("\n");
}

export const productGet: ToolDefinition<typeof input, typeof output> = {
    name: "product_get",
    title: "Get a product",
    description:
        "Get one product / مشاهده محصول by id, SKU or slug: prices as {rial, toman, display}, sale window, stock, categories, brands, tags, attributes, images; optionally variations, inventory rows, 30-day sales and the description. Returns updated_at to pass to product_update.",
    toolset: "catalog",
    access: "read",
    capability: "catalog.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: [
        "admin.products.index",
        "admin.products.show",
        "admin.variations.index",
        "admin.products.inventory",
        "admin.products.performance",
    ],
    async handler(args, ctx) {
        const id = await resolveProductId(ctx, args.product);
        const context = await conventionsOf(ctx);
        const row = await fetchProduct(ctx, id);
        const out = productOut(row, context, ctx);
        const include = new Set(args.include ?? []);

        if (include.has("description")) {
            const html = text(row.description) ?? text(translationOf(row)?.description);
            out.description = html === null ? null : htmlToText(html);
        }
        if (include.has("variations") && out.type === "variable") {
            const response = await ctx.api.request({
                route: "admin.variations.index",
                method: "GET",
                path: `${PRODUCTS_PATH}/${id}/variations`,
                query: { limit: 100 },
            });
            out.variations = readPage<Row>(response.data).rows.map((entry) => variationOf(entry, context));
        } else if (include.has("variations")) {
            out.variations = [];
        }
        if (include.has("inventory")) {
            const response = await ctx.api.request<{ data?: Row[] }>({
                route: "admin.products.inventory",
                method: "GET",
                path: `${PRODUCTS_PATH}/${id}/inventory`,
            });
            out.inventory = (response.data?.data ?? []).map(stockRowOf);
        }
        if (include.has("performance")) {
            const performance = await optional(() =>
                ctx.api.request<{ data?: Row }>({
                    route: "admin.products.performance",
                    method: "GET",
                    path: `${PRODUCTS_PATH}/${id}/performance`,
                    query: { days: 30 },
                }),
            );
            const data = performance?.data?.data;
            out.performance =
                data === undefined
                    ? null
                    : {
                          days: num(data.days) ?? 30,
                          units: num(data.units) ?? 0,
                          orders: num(data.orders) ?? 0,
                          revenue: moneyOut(num(data.revenue_minor) ?? 0, context.money),
                      };
        }
        return ok(out, summary(out));
    },
};
