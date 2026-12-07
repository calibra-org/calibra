import { z } from "zod";

import { fitItems, NARROW_HINT } from "../../conventions/budget";
import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { cursorInput, limitInput, MAX_CUSTOMER_LIMIT, nextCursor, readCursor } from "../../conventions/pagination";
import { conventionsOf, num, ok, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import { CUSTOMER_STATUSES, customerEmail, customerName, CUSTOMERS_PATH, mobileNeedle, storedStatus, wireStatus } from "./shared";

/**
 * `customers_search` (`docs/mcp.md` §5.5): customers with their contact details. Every row the API
 * answers is counted against the member's daily customer-row budget (route policy `count`; the API
 * clamps `limit` to the rows left), so `rows_left_today` comes back with the list. Past the budget
 * the API refuses with `BUDGET_EXCEEDED`, whose fix names `customers_export_preview`.
 */

const SORTS = ["created_desc", "created_asc", "name_asc"] as const;
const SORT_PARAM: Record<(typeof SORTS)[number], string> = {
    created_desc: "created_at:desc",
    created_asc: "created_at:asc",
    name_asc: "last_name:asc",
};
const ROWS_METRIC = "customer_rows_per_day";

const input = z
    .object({
        query: z
            .string()
            .trim()
            .min(1)
            .max(120)
            .optional()
            .describe("Name, phone (any digits or prefix), email, city or postcode."),
        tags: z
            .array(z.string().trim().min(1).max(40))
            .min(1)
            .max(10)
            .optional()
            .describe("Customer tag names (برچسب); any of them."),
        status: z.enum(CUSTOMER_STATUSES).optional().describe("active, or blocked (مسدود)."),
        has_orders: z.boolean().optional(),
        sort: z.enum(SORTS).optional().describe("Default created_desc."),
        limit: limitInput(MAX_CUSTOMER_LIMIT),
        cursor: cursorInput,
    })
    .strict();

const item = z.object({
    id: z.number(),
    name: z.string(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    status: z.string(),
    orders_count: z.number().nullable(),
    total_spent: moneyOutput.nullable(),
    last_order_at: dateOutput.nullable(),
    tags: z.array(z.string()),
    admin_url: z.string(),
});
type Item = z.infer<typeof item>;

const output = z.object({
    items: z.array(item),
    total: z.number(),
    next_cursor: z.string().nullable(),
    rows_left_today: z.number().nullable(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});

type Args = z.infer<typeof input>;
type Row = Record<string, unknown>;

/** The `GET /customers` params for the filters. */
export function customerListQuery(args: Args): Record<string, string | boolean | string[] | undefined> {
    const filters: string[] = [];
    if (args.status !== undefined) filters.push(`status:eq:${storedStatus(args.status)}`);
    let q: string | undefined;
    if (args.query !== undefined) q = mobileNeedle(args.query) ?? args.query;
    return {
        q,
        tags: args.tags === undefined ? undefined : args.tags.join(","),
        with_orders: args.has_orders === true ? true : undefined,
        no_orders: args.has_orders === false ? true : undefined,
        include_stats: true,
        "filter[]": filters.length > 0 ? filters : undefined,
        "sort[]": [SORT_PARAM[args.sort ?? "created_desc"]],
    };
}

function itemOf(row: Row, context: ShopContext, ctx: ToolContext): Item {
    const id = num(row.id) ?? 0;
    return {
        id,
        name: customerName(row),
        phone: text(row.phone),
        email: customerEmail(row),
        status: wireStatus(row.status),
        orders_count: num(row.lifetime_order_count),
        total_spent: maybeMoneyOut(num(row.lifetime_spend_minor), context.money),
        last_order_at: maybeDateOut(text(row.last_order_at), context.timezone),
        tags: Array.isArray(row.tags) ? (row.tags as unknown[]).map(text).filter((tag): tag is string => tag !== null) : [],
        admin_url: ctx.adminUrl(adminPath("customer", { id })),
    };
}

/** Rows left today after this page: the budget at the start of the MCP request minus the rows served. */
function rowsLeft(context: ShopContext, served: number): number | null {
    const budget = context.raw.budgets_today?.[ROWS_METRIC];
    if (budget === undefined || typeof budget.limit !== "number") return null;
    return Math.max(0, budget.limit - (budget.used ?? 0) - served);
}

function summary(items: Item[], total: number, left: number | null): string {
    const head = items.length === 0 ? "No customers match." : `${items.length} of ${total} customer(s):`;
    const lines = items
        .slice(0, 15)
        .map(
            (entry) =>
                `- ${entry.name} (#${entry.id})${entry.phone ? ` ${entry.phone}` : ""}, ${entry.orders_count ?? 0} order(s), ${entry.total_spent?.display ?? "?"}`,
        );
    const more = items.length > 15 ? `\n… and ${items.length - 15} more in structured content.` : "";
    const budget = left === null ? "" : `\nCustomer rows left today: ${left}.`;
    return `${head}\n${lines.join("\n")}${more}${budget}`.trim();
}

export const customersSearch: ToolDefinition<typeof input, typeof output> = {
    name: "customers_search",
    title: "Search customers",
    description:
        "Search customers / جستجوی مشتری‌ها by name, phone, email, city or postcode, tags, status and whether they ordered. Rows include contact details and count against a daily customer-row limit; for a list larger than the limit use customers_export_preview.",
    toolset: "customers",
    access: "read",
    capability: "customers.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.customers.index"],
    async handler(args, ctx) {
        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters);
        const context = await conventionsOf(ctx);
        const response = await ctx.api.request({
            route: "admin.customers.index",
            method: "GET",
            path: CUSTOMERS_PATH,
            query: { ...customerListQuery(args), page: page.page, limit: page.limit },
        });
        const { rows, meta } = readPage<Row>(response.data);
        const items = rows.map((row) => itemOf(row, context, ctx));
        /** A limit the API clamped to the budget would shift the pages; stop paging instead. */
        const clamped = rows.length < page.limit && meta.limit < page.limit;
        const next = clamped ? null : nextCursor(page.page, page.limit, meta.lastPage, filters);
        const left = rowsLeft(context, rows.length);
        const build = (kept: readonly Item[]) => ({
            items: [...kept],
            total: meta.total,
            next_cursor: next,
            rows_left_today: left,
        });
        const fitted = fitItems(items, build);
        let structured: z.infer<typeof output> = build(fitted.kept);
        if (fitted.truncated) structured = { ...structured, truncated: true, hint: NARROW_HINT };
        else if (clamped) structured = { ...structured, hint: "daily customer-row limit reached; use customers_export_preview" };
        return ok(structured, summary(fitted.kept, meta.total, left));
    },
};
