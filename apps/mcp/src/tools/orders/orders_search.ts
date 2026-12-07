import { z } from "zod";

import { toolError } from "../../api/errors";
import { fitItems, NARROW_HINT } from "../../conventions/budget";
import {
    addDays,
    dateInput,
    dateOutput,
    maybeDateOut,
    parseDateInput,
    presetInput,
    resolvePreset,
    zonedToUtc,
} from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyInput, moneyOutput, toRial } from "../../conventions/money";
import { cursorInput, limitInput, nextCursor, readCursor } from "../../conventions/pagination";
import { clip, normalizeMobile, numericQuery } from "../../conventions/text";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

/**
 * `orders_search` (`docs/mcp.md` §5.4): the order list with filters, and the counts by status. The
 * list route masks customer contact details for grant requests (route policy `mask`), so each row
 * carries a customer stub `{ id, name }` only; `order_get` returns the full record (counted).
 * A query that is only digits is matched as an order number; anything else goes to the list's
 * `q` (order number, billing email, name and phone after WP-7's extension).
 */

export const ORDER_STATUSES = [
    "pending",
    "on_hold",
    "processing",
    "completed",
    "cancelled",
    "refunded",
    "failed",
    "draft",
] as const;
const SORTS = ["created_desc", "created_asc", "total_desc"] as const;

const input = z
    .object({
        query: z
            .string()
            .trim()
            .min(1)
            .max(120)
            .optional()
            .describe("Order number, billing email, billing name or billing phone."),
        status: z.array(z.enum(ORDER_STATUSES)).min(1).max(ORDER_STATUSES.length).optional(),
        paid: z.boolean().optional().describe("true: paid orders only; false: unpaid only."),
        province: z
            .string()
            .trim()
            .min(1)
            .max(40)
            .optional()
            .describe("Ship-to province: a name in Persian or English («تهران», «اصفهان», Tehran) or a code (IR-24)."),
        created_from: dateInput.optional(),
        created_to: dateInput.optional(),
        period: presetInput
            .optional()
            .describe(
                "A preset window in the shop zone (Jalali months; week starts Saturday). Not with created_from/created_to.",
            ),
        customer_id: z.number().int().positive().optional(),
        total_min: moneyInput.optional(),
        total_max: moneyInput.optional(),
        sort: z.enum(SORTS).optional().describe("Default created_desc."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const item = z.object({
    id: z.number(),
    number: z.number(),
    status: z.string(),
    paid: z.boolean(),
    total: moneyOutput.nullable(),
    customer: z.object({ id: z.number().nullable(), name: z.string() }),
    city: z.string().nullable(),
    province: z.string().nullable(),
    items_count: z.number().nullable(),
    created_at: dateOutput.nullable(),
    has_note: z.boolean(),
    admin_url: z.string(),
});
type Item = z.infer<typeof item>;

const output = z.object({
    items: z.array(item),
    total: z.number(),
    counts_by_status: z.record(z.string(), z.number()).nullable(),
    next_cursor: z.string().nullable(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});

const SORT_PARAM: Record<(typeof SORTS)[number], string> = {
    created_desc: "created_at:desc",
    created_asc: "created_at:asc",
    total_desc: "grand_total:desc",
};

type Args = z.infer<typeof input>;

/** The created window as UTC instants, from a preset or explicit bounds. */
function createdWindow(args: Args, context: ShopContext): { from?: Date; to?: Date } {
    if (args.period !== undefined) {
        if (args.created_from !== undefined || args.created_to !== undefined) {
            throw toolError("INVALID_INPUT", "Use either period or created_from/created_to, not both.", { field: "period" });
        }
        const range = resolvePreset(args.period, context.now, context.timezone);
        const [y, m, d] = range.from.split("-").map(Number) as [number, number, number];
        const [ty, tm, td] = addDays(range.to, 1).split("-").map(Number) as [number, number, number];
        return {
            from: zonedToUtc({ y, m, d }, { h: 0, mi: 0, s: 0 }, context.timezone),
            to: new Date(zonedToUtc({ y: ty, m: tm, d: td }, { h: 0, mi: 0, s: 0 }, context.timezone).getTime() - 1),
        };
    }
    return {
        from: args.created_from === undefined ? undefined : parseDateInput(args.created_from, "from", context.timezone),
        to: args.created_to === undefined ? undefined : parseDateInput(args.created_to, "to", context.timezone),
    };
}

/** The `GET /orders` params for the filters. */
export function orderListQuery(args: Args, context: ShopContext): Record<string, string | number | string[] | undefined> {
    const filters: string[] = [];
    let q: string | undefined;
    if (args.query !== undefined) {
        const orderNumber = numericQuery(args.query);
        const phone = normalizeMobile(args.query);
        if (orderNumber !== null && phone === null) filters.push(`order_number:eq:${orderNumber}`);
        else q = phone ?? args.query;
    }
    if (args.status !== undefined) filters.push(`status:in:${args.status.join(",")}`);
    if (args.paid !== undefined) filters.push(args.paid ? "date_paid_at:notnull" : "date_paid_at:isnull");
    if (args.customer_id !== undefined) filters.push(`customer_id:eq:${args.customer_id}`);
    if (args.total_min !== undefined) filters.push(`grand_total:gte:${toRial(args.total_min, "total_min")}`);
    if (args.total_max !== undefined) filters.push(`grand_total:lte:${toRial(args.total_max, "total_max")}`);
    const window = createdWindow(args, context);
    if (window.from !== undefined) filters.push(`created_at:gte:${window.from.toISOString()}`);
    if (window.to !== undefined) filters.push(`created_at:lte:${window.to.toISOString()}`);
    return {
        q,
        province: args.province,
        "filter[]": filters.length > 0 ? filters : undefined,
        "sort[]": [SORT_PARAM[args.sort ?? "created_desc"]],
    };
}

function customerStub(row: Record<string, unknown>): { id: number | null; name: string } {
    const customer = row.customer as
        | { id?: unknown; first_name?: unknown; last_name?: unknown; name?: unknown }
        | null
        | undefined;
    const name =
        text(row.customer_name) ??
        ([text(customer?.first_name), text(customer?.last_name)].filter(Boolean).join(" ") || text(customer?.name)) ??
        "";
    return { id: num(row.customer_id) ?? num(customer?.id), name: clip(name || "—", 120) };
}

/** The API sends the ship-to province as a region (`{ id, code, name }`) named in the request locale. */
function provinceName(value: unknown): string | null {
    if (value === null || typeof value !== "object") return null;
    const region = value as { name?: unknown; code?: unknown };
    return text(region.name) ?? text(region.code);
}

function toItem(row: Record<string, unknown>, context: ShopContext, ctx: ToolContext): Item {
    const orderId = num(row.id) ?? 0;
    const note = row.customer_note;
    return {
        id: orderId,
        number: num(row.order_number) ?? orderId,
        status: text(row.status) ?? "unknown",
        paid: text(row.date_paid_at) !== null || row.payment_status === "paid",
        total: maybeMoneyOut(num(row.grand_total), context.money),
        customer: customerStub(row),
        city: text(row.shipping_city),
        province: provinceName(row.shipping_province),
        items_count: num(row.item_count),
        created_at: maybeDateOut(text(row.created_at), context.timezone),
        has_note: row.has_note === true || (typeof note === "string" && note.trim().length > 0),
        admin_url: ctx.adminUrl(adminPath("order", { id: orderId })),
    };
}

function summary(items: Item[], total: number, counts: Record<string, number> | null): string {
    const head = items.length === 0 ? "No orders match." : `${items.length} of ${total} order(s):`;
    const lines = items
        .slice(0, 15)
        .map(
            (entry) =>
                `- #${entry.number} ${entry.status}${entry.paid ? " paid" : ""}, ${entry.total?.display ?? "?"}, ${entry.customer.name}, ${entry.created_at?.jalali ?? ""}`,
        );
    const more = items.length > 15 ? `\n… and ${items.length - 15} more in structured content.` : "";
    const countLine =
        counts === null
            ? ""
            : `\nAll orders by status: ${Object.entries(counts)
                  .filter(([, value]) => value > 0)
                  .map(([key, value]) => `${key} ${value}`)
                  .join(", ")}.`;
    return `${head}\n${lines.join("\n")}${more}${countLine}`.trim();
}

export const ordersSearch: ToolDefinition<typeof input, typeof output> = {
    name: "orders_search",
    title: "Search orders",
    description:
        "Search orders / جستجوی سفارش‌ها by number, billing email/name/phone, status, paid, province, created date or period preset (Jalali), customer and total range (money needs a unit). Rows show the customer's name only; open the order for contact details. Includes counts by status.",
    toolset: "orders",
    access: "read",
    capability: "orders.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.orders.index", "admin.orders.counts"],
    async handler(args, ctx) {
        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters);
        const context = await conventionsOf(ctx);
        const query = orderListQuery(args, context);

        const [list, counts] = await Promise.all([
            ctx.api.request({
                route: "admin.orders.index",
                method: "GET",
                path: "/api/v1/admin/orders",
                query: { ...query, page: page.page, limit: page.limit },
            }),
            optional(() =>
                ctx.api.request<{ data?: Record<string, unknown> }>({
                    route: "admin.orders.counts",
                    method: "GET",
                    path: "/api/v1/admin/orders/counts",
                }),
            ),
        ]);
        const { rows, meta } = readPage<Record<string, unknown>>(list.data);
        let countsByStatus: Record<string, number> | null = null;
        if (counts?.data?.data !== undefined) {
            countsByStatus = {};
            for (const [status, value] of Object.entries(counts.data.data)) {
                const count = num(value);
                if (count !== null) countsByStatus[status] = count;
            }
        }

        const items = rows.map((row) => toItem(row, context, ctx));
        const next = nextCursor(page.page, page.limit, meta.lastPage, filters);
        const build = (kept: readonly Item[]) => ({
            items: [...kept],
            total: meta.total,
            counts_by_status: countsByStatus,
            next_cursor: next,
        });
        const fitted = fitItems(items, build);
        const structured: z.infer<typeof output> = fitted.truncated
            ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT }
            : build(fitted.kept);
        return ok(structured, summary(fitted.kept, meta.total, countsByStatus));
    },
};
