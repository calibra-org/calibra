import { z } from "zod";

import { fitItems, NARROW_HINT } from "../../conventions/budget";
import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyInput, moneyOutput, toRial } from "../../conventions/money";
import { cursorInput, limitInput, nextCursor, readCursor } from "../../conventions/pagination";
import { clip } from "../../conventions/text";
import { conventionsOf, num, ok, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

/**
 * `products_search` (`docs/mcp.md` §5.3): the product list with filters. Filters go to
 * `GET /products` (TableView `filter[]` plus its top-level catalog params). A free-text `query`
 * first ranks ids through the Persian-aware product picker (`GET /products/picker`), then reads
 * those rows with the other filters, keeping the picker's relevance order unless a sort is given.
 */

const STATUSES = ["publish", "draft", "private", "pending"] as const;
const STOCK_STATUSES = ["instock", "outofstock", "onbackorder"] as const;
const SORTS = ["updated_desc", "created_desc", "price_asc", "price_desc", "name_asc"] as const;

/** The picker's page size cap (`PICKER_MAX_LIMIT`). */
const PICKER_MAX_LIMIT = 50;

const id = z.number().int().positive();

export const productsFilterInput = z
    .object({
        query: z
            .string()
            .trim()
            .min(1)
            .max(120)
            .optional()
            .describe("Name or SKU words, Persian or English (spelling variants folded)."),
        status: z.array(z.enum(STATUSES)).min(1).max(STATUSES.length).optional(),
        category_id: id.optional(),
        brand_id: id.optional(),
        tag_id: id.optional(),
        stock_status: z.enum(STOCK_STATUSES).optional(),
        price_min: moneyInput.optional().describe("Lowest regular price; unit required."),
        price_max: moneyInput.optional().describe("Highest regular price; unit required."),
        low_stock: z.boolean().optional().describe("Only tracked products at or under their low-stock threshold."),
    })
    .strict();

const input = productsFilterInput
    .extend({
        sort: z.enum(SORTS).optional().describe("Default: relevance with a query, else updated_desc."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const item = z.object({
    id: z.number(),
    name: z.string(),
    sku: z.string().nullable(),
    status: z.string(),
    price: moneyOutput.nullable(),
    sale_price: moneyOutput.optional(),
    stock: z.object({ status: z.string().nullable(), quantity: z.number().optional() }),
    categories: z.array(z.string()),
    updated_at: dateOutput.nullable(),
    admin_url: z.string(),
});
type Item = z.infer<typeof item>;

const output = z.object({
    items: z.array(item),
    total: z.number(),
    next_cursor: z.string().nullable(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});

const SORT_PARAM: Record<(typeof SORTS)[number], string> = {
    updated_desc: "updated_at:desc",
    created_desc: "created_at:desc",
    price_asc: "regular_price:asc",
    price_desc: "regular_price:desc",
    name_asc: "name:asc",
};

const STOCK_ALIASES: Record<string, string> = { in_stock: "instock", out_of_stock: "outofstock", on_backorder: "onbackorder" };

type Query = Record<string, string | number | boolean | string[] | undefined>;

/** The `GET /products` params of the filters (everything but `query`, paging and sort). */
export function filterQuery(args: z.infer<typeof productsFilterInput>): Query {
    const filters: string[] = [];
    if (args.status !== undefined) filters.push(`status:in:${args.status.join(",")}`);
    if (args.price_min !== undefined) filters.push(`regular_price:gte:${toRial(args.price_min, "price_min")}`);
    if (args.price_max !== undefined) filters.push(`regular_price:lte:${toRial(args.price_max, "price_max")}`);
    return {
        "filter[]": filters.length > 0 ? filters : undefined,
        category: args.category_id,
        brand: args.brand_id,
        tag: args.tag_id,
        stock_status: args.stock_status,
        stock_level: args.low_stock === true ? "low" : undefined,
    };
}

function toItem(row: Record<string, unknown>, context: ShopContext, ctx: ToolContext): Item {
    const productId = num(row.id) ?? 0;
    const inventory = row.inventory as { total?: unknown; locations?: Array<{ manage_stock?: unknown }> } | undefined;
    const managed = (inventory?.locations ?? []).some((location) => location.manage_stock === true);
    const rawStatus = text(row.stock_status);
    const categories = Array.isArray(row.categories) ? (row.categories as Array<{ name?: unknown }>) : [];
    const sale = num(row.sale_price);
    const out: Item = {
        id: productId,
        name: clip(text(row.name) ?? `#${productId}`, 200),
        sku: text(row.sku),
        status: text(row.status) ?? "unknown",
        price: maybeMoneyOut(num(row.regular_price), context.money),
        stock: { status: rawStatus === null ? null : (STOCK_ALIASES[rawStatus] ?? rawStatus) },
        categories: categories.map((category) => text(category.name)).filter((name): name is string => name !== null),
        updated_at: maybeDateOut(text(row.updated_at), context.timezone),
        admin_url: ctx.adminUrl(adminPath("product", { id: productId })),
    };
    if (sale !== null && row.on_sale !== false) out.sale_price = maybeMoneyOut(sale, context.money) ?? undefined;
    const quantity = num(inventory?.total);
    if (managed && quantity !== null) out.stock.quantity = quantity;
    return out;
}

function summary(items: Item[], total: number): string {
    if (items.length === 0) return "No products match.";
    const lines = items
        .slice(0, 15)
        .map(
            (entry) =>
                `- ${entry.id} «${entry.name}»${entry.sku ? ` [${entry.sku}]` : ""} ${entry.status}, ${entry.price?.display ?? "no price"}, ${entry.stock.status ?? "?"}`,
        );
    const more = items.length > 15 ? `\n… and ${items.length - 15} more in structured content.` : "";
    return `${items.length} of ${total} product(s):\n${lines.join("\n")}${more}`;
}

export const productsSearch: ToolDefinition<typeof input, typeof output> = {
    name: "products_search",
    title: "Search products",
    description:
        "Search products / جستجوی محصولات by name or SKU, status, category, brand, tag, stock status, low stock and price range (money needs a unit). Returns prices as {rial, toman, display}, stock and dashboard links, paginated with next_cursor.",
    toolset: "catalog",
    access: "read",
    capability: "catalog.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.products.index", "admin.products.picker"],
    async handler(args, ctx) {
        const { cursor, limit: requestedLimit, ...filters } = args;
        const page = readCursor(cursor, requestedLimit, filters);
        const context = await conventionsOf(ctx);
        const base = filterQuery(args);
        const sort = args.sort === undefined ? undefined : [SORT_PARAM[args.sort]];

        let rows: Array<Record<string, unknown>>;
        let total: number;
        let lastPage: number;
        let pageSize = page.limit;

        if (args.query === undefined) {
            const response = await ctx.api.request({
                route: "admin.products.index",
                method: "GET",
                path: "/api/v1/admin/products",
                query: { ...base, "sort[]": sort ?? [SORT_PARAM.updated_desc], page: page.page, limit: page.limit },
            });
            const list = readPage<Record<string, unknown>>(response.data);
            rows = list.rows;
            total = list.meta.total;
            lastPage = list.meta.lastPage;
        } else {
            pageSize = Math.min(page.limit, PICKER_MAX_LIMIT);
            const picked = await ctx.api.request({
                route: "admin.products.picker",
                method: "GET",
                path: "/api/v1/admin/products/picker",
                query: {
                    q: args.query,
                    page: page.page,
                    limit: pageSize,
                    status: args.status?.join(","),
                    category: args.category_id,
                },
            });
            const pickedPage = readPage<{ id?: unknown }>(picked.data);
            const ids = pickedPage.rows.map((row) => num(row.id)).filter((value): value is number => value !== null);
            total = pickedPage.meta.total;
            lastPage = pickedPage.meta.lastPage;
            if (ids.length === 0) {
                rows = [];
            } else {
                const response = await ctx.api.request({
                    route: "admin.products.index",
                    method: "GET",
                    path: "/api/v1/admin/products",
                    query: { ...base, ids: ids.join(","), "sort[]": sort, page: 1, limit: ids.length },
                });
                const found = readPage<Record<string, unknown>>(response.data).rows;
                if (sort === undefined) {
                    const byId = new Map(found.map((row) => [num(row.id), row]));
                    rows = ids.map((value) => byId.get(value)).filter((row): row is Record<string, unknown> => row !== undefined);
                } else {
                    rows = found;
                }
            }
        }

        const items = rows.map((row) => toItem(row, context, ctx));
        const next = nextCursor(page.page, pageSize, lastPage, filters);
        const build = (kept: readonly Item[]) => ({ items: [...kept], total, next_cursor: next });
        const fitted = fitItems(items, build);
        const structured: z.infer<typeof output> = fitted.truncated
            ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT }
            : build(fitted.kept);
        return ok(structured, summary(fitted.kept, total));
    },
};
