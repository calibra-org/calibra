import { z } from "zod";

import { fitItems, NARROW_HINT } from "../../conventions/budget";
import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { cursorInput, limitInput, nextCursor, readCursor } from "../../conventions/pagination";
import { clip, untrusted, untrustedBlock, untrustedOutput } from "../../conventions/text";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import { orderRefInput, resolveOrderId } from "./shared";

/**
 * `returns_search` (`docs/mcp.md` §5.4): return requests by status or order, with the counts by
 * status; `return_id` reads one. The routes mask the customer's phone (policy `mask`), so rows carry
 * the customer's name only. The shopper's reason text comes back only with `include_text`, wrapped
 * as untrusted text (§6.10).
 */

export const RETURN_STATUSES = ["requested", "approved", "rejected", "received", "refunded", "cancelled"] as const;
const RETURNS_PATH = "/api/v1/admin/returns";

const input = z
    .object({
        return_id: z.number().int().positive().optional().describe("Read one return request by id."),
        status: z.array(z.enum(RETURN_STATUSES)).min(1).max(RETURN_STATUSES.length).optional(),
        order: orderRefInput.optional(),
        include_text: z.boolean().optional().describe("Include the shopper's reason text, wrapped as untrusted data."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const item = z.object({
    id: z.number(),
    number: z.number().nullable(),
    order: z.object({ id: z.number(), number: z.number().nullable() }),
    customer: z.object({ id: z.number().nullable(), name: z.string() }),
    status: z.string(),
    items: z.array(z.object({ name: z.string(), variant: z.string().nullable(), quantity: z.number() })),
    reason_code: z.string().nullable(),
    has_text: z.boolean(),
    reason_text: untrustedOutput.optional(),
    refund_amount: moneyOutput.nullable(),
    created_at: dateOutput.nullable(),
    admin_url: z.string(),
});
type Item = z.infer<typeof item>;

const output = z.object({
    items: z.array(item),
    total: z.number(),
    counts: z.record(z.string(), z.number()).nullable(),
    next_cursor: z.string().nullable(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});

type Row = Record<string, unknown>;

function itemOf(row: Row, context: ShopContext, ctx: ToolContext, includeText: boolean): Item {
    const id = num(row.id) ?? 0;
    const customer = (row.customer ?? null) as Row | null;
    const description = text(row.description);
    const lines = Array.isArray(row.items) ? (row.items as Row[]) : [];
    const out: Item = {
        id,
        number: num(row.return_number),
        order: { id: num(row.order_id) ?? 0, number: num(row.order_number) },
        customer: { id: num(customer?.id), name: clip(text(customer?.name) ?? "—", 120) },
        status: text(row.status) ?? "unknown",
        items: lines.slice(0, 20).map((entry) => ({
            name: clip(text(entry.name) ?? "—", 160),
            variant: text(entry.variant_label),
            quantity: num(entry.quantity) ?? 0,
        })),
        reason_code: text(row.reason),
        has_text: description !== null,
        refund_amount: maybeMoneyOut(num(row.refund_amount), context.money),
        created_at: maybeDateOut(text(row.requested_at) ?? text(row.created_at), context.timezone),
        admin_url: ctx.adminUrl(adminPath("return", { id })),
    };
    if (includeText && description !== null) out.reason_text = untrusted("return.description", description);
    return out;
}

function summary(items: Item[], total: number, counts: Record<string, number> | null): string {
    const head = items.length === 0 ? "No return requests match." : `${items.length} of ${total} return request(s):`;
    const lines = items.slice(0, 12).map((entry) => {
        const reason = entry.reason_text === undefined ? "" : ` ${untrustedBlock(entry.reason_text)}`;
        return `- #${entry.number ?? entry.id} order #${entry.order.number ?? entry.order.id} ${entry.status}, ${entry.reason_code ?? ""}, ${entry.customer.name}${reason}`;
    });
    const countLine =
        counts === null
            ? ""
            : `\nBy status: ${Object.entries(counts)
                  .filter(([key, value]) => key !== "all" && value > 0)
                  .map(([key, value]) => `${key} ${value}`)
                  .join(", ")}.`;
    return `${head}\n${lines.join("\n")}${countLine}`.trim();
}

export const returnsSearch: ToolDefinition<typeof input, typeof output> = {
    name: "returns_search",
    title: "Search return requests",
    description:
        "Search return requests / درخواست‌های مرجوعی by status or order, or read one by return_id, with counts by status. Rows show the customer's name only; the shopper's reason text only with include_text.",
    toolset: "orders",
    access: "read",
    capability: "orders.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.orders.index", "admin.returns.index", "admin.returns.counts", "admin.returns.show"],
    async handler(args, ctx) {
        const context = await conventionsOf(ctx);
        const includeText = args.include_text === true;
        if (args.return_id !== undefined) {
            const response = await ctx.api.request<{ data?: Row }>({
                route: "admin.returns.show",
                method: "GET",
                path: `${RETURNS_PATH}/${args.return_id}`,
            });
            const one = itemOf(response.data?.data ?? {}, context, ctx, includeText);
            return ok({ items: [one], total: 1, counts: null, next_cursor: null }, summary([one], 1, null));
        }

        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters);
        const filter: string[] = [];
        if (args.status !== undefined) filter.push(`status:in:${args.status.join(",")}`);
        if (args.order !== undefined) filter.push(`order_id:eq:${await resolveOrderId(ctx, args.order)}`);
        const [list, counts] = await Promise.all([
            ctx.api.request({
                route: "admin.returns.index",
                method: "GET",
                path: RETURNS_PATH,
                query: {
                    "filter[]": filter.length > 0 ? filter : undefined,
                    "sort[]": ["requested_at:desc"],
                    page: page.page,
                    limit: page.limit,
                },
            }),
            optional(() =>
                ctx.api.request<{ data?: Record<string, unknown> }>({
                    route: "admin.returns.counts",
                    method: "GET",
                    path: `${RETURNS_PATH}/counts`,
                }),
            ),
        ]);
        const { rows, meta } = readPage<Row>(list.data);
        let countsByStatus: Record<string, number> | null = null;
        if (counts?.data?.data !== undefined) {
            countsByStatus = {};
            for (const [status, value] of Object.entries(counts.data.data)) {
                const count = num(value);
                if (count !== null) countsByStatus[status] = count;
            }
        }
        const items = rows.map((row) => itemOf(row, context, ctx, includeText));
        const next = nextCursor(page.page, page.limit, meta.lastPage, filters);
        const build = (kept: readonly Item[]) => ({
            items: [...kept],
            total: meta.total,
            counts: countsByStatus,
            next_cursor: next,
        });
        const fitted = fitItems(items, build);
        const structured: z.infer<typeof output> = fitted.truncated
            ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT }
            : build(fitted.kept);
        return ok(structured, summary(fitted.kept, meta.total, countsByStatus));
    },
};
