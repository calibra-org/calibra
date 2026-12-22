import { z } from "zod";

import { fitItems } from "../../conventions/budget";
import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { cursorInput, limitInput, MAX_CUSTOMER_LIMIT, nextCursor, readCursor } from "../../conventions/pagination";
import { clip, numericQuery } from "../../conventions/text";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import { documentLabel, numberOf, type Row, rowOf, SALES_INVOICES_PATH } from "./shared";

/**
 * `sales_invoices_list` (`docs/mcp.md` §5.12): the shop's proformas and invoices with the counts by
 * tab. Each row names its buyer with their mobile, so the API counts the rows against the daily
 * customer-row budget and pages are capped like customer lists. The counts never carry the search:
 * the API refuses a grant's search there, because the totals are not counted (an identity oracle).
 */

const TABS = ["all", "draft", "open", "expired", "paid", "cancelled"] as const;

const input = z
    .object({
        tab: z
            .enum(TABS)
            .optional()
            .describe(
                "draft (پیش‌نویس), open (در انتظار پرداخت), expired (منقضی‌شده), paid (پرداخت‌شده), cancelled (لغوشده); default all.",
            ),
        query: z
            .string()
            .trim()
            .min(1)
            .max(120)
            .optional()
            .describe("Document number, buyer name or digits of the buyer's mobile (any digits or prefix)."),
        kind: z.enum(["proforma", "invoice"]).optional().describe("proforma (پیش‌فاکتور) or invoice (فاکتور)."),
        limit: limitInput(MAX_CUSTOMER_LIMIT),
        cursor: cursorInput,
    })
    .strict();

const item = z.object({
    id: z.number(),
    kind: z.string(),
    state: z.string(),
    number: z.number().nullable(),
    buyer: z.object({
        first_name: z.string().nullable(),
        last_name: z.string().nullable(),
        phone: z.string().nullable(),
    }),
    grand_total: moneyOutput.nullable(),
    created_at: dateOutput.nullable(),
    expires_at: dateOutput.nullable(),
    admin_url: z.string(),
});
type Item = z.infer<typeof item>;

const output = z.object({
    items: z.array(item),
    total: z.number(),
    /** Every document of the asked kind by tab, whatever `tab` and `query` say. */
    counts: z.record(z.string(), z.number()).nullable(),
    next_cursor: z.string().nullable(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});

function toItem(row: Row, context: ShopContext, ctx: ToolContext): Item {
    const id = num(row.id) ?? 0;
    const buyer = rowOf(row.buyer);
    return {
        id,
        kind: text(row.kind) ?? "unknown",
        state: text(row.state) ?? "unknown",
        number: numberOf(row),
        buyer: { first_name: text(buyer.first_name), last_name: text(buyer.last_name), phone: text(buyer.phone) },
        grand_total: maybeMoneyOut(num(row.grand_total), context.money),
        created_at: maybeDateOut(text(row.created_at), context.timezone),
        expires_at: maybeDateOut(text(row.expires_at), context.timezone),
        admin_url: ctx.adminUrl(adminPath("salesInvoice", { id })),
    };
}

function line(entry: Item): string {
    const name = clip([entry.buyer.first_name, entry.buyer.last_name].filter(Boolean).join(" ") || "no buyer name", 120);
    const expiry = entry.state === "open" && entry.expires_at !== null ? `, until ${entry.expires_at.jalali}` : "";
    return `- [${entry.id}] ${documentLabel(entry)}: ${entry.grand_total?.display ?? "?"}, ${name}${expiry}`;
}

function summary(items: readonly Item[], total: number, counts: Record<string, number> | null): string {
    const head = items.length === 0 ? "No sales invoices match." : `${items.length} of ${total} document(s), [id] first:`;
    const lines = [head, ...items.slice(0, 12).map(line)];
    if (items.length > 12) lines.push(`… and ${items.length - 12} more in structured content.`);
    if (counts !== null) {
        const parts = Object.entries(counts).map(([tab, count]) => `${tab} ${count}`);
        lines.push(`All documents by state: ${parts.join(", ")}.`);
    }
    return lines.join("\n");
}

export const salesInvoicesList: ToolDefinition<typeof input, typeof output> = {
    name: "sales_invoices_list",
    title: "List sales invoices",
    description:
        "List the shop's sales invoices and proformas / فاکتورها و پیش‌فاکتورها by state, kind, number, buyer name or mobile, newest first, with counts by state. These are documents the shop sends a customer to pay online, not orders and not the shop's own Raayti bills.",
    toolset: "sales_invoices",
    access: "read",
    capability: "sales_invoices.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.sales_invoices.index", "admin.sales_invoices.counts"],
    async handler(args, ctx) {
        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters, MAX_CUSTOMER_LIMIT);
        const context = await conventionsOf(ctx);
        const filter = args.kind === undefined ? {} : { "filter[]": [`kind:eq:${args.kind}`] };
        const [list, counted] = await Promise.all([
            ctx.api.request({
                route: "admin.sales_invoices.index",
                method: "GET",
                path: SALES_INVOICES_PATH,
                query: {
                    ...filter,
                    tab: args.tab,
                    q: args.query === undefined ? undefined : (numericQuery(args.query) ?? args.query),
                    page: page.page,
                    limit: page.limit,
                },
            }),
            optional(() =>
                ctx.api.request<{ data?: Row }>({
                    route: "admin.sales_invoices.counts",
                    method: "GET",
                    path: `${SALES_INVOICES_PATH}/counts`,
                    query: filter,
                }),
            ),
        ]);
        const { rows, meta } = readPage<Row>(list.data);
        const counts =
            counted === null
                ? null
                : Object.fromEntries(TABS.map((tab) => [tab, num(rowOf(counted.data?.data)[tab]) ?? 0] as const));
        const items = rows.map((row) => toItem(row, context, ctx));
        const next = nextCursor(page.page, page.limit, meta.lastPage, filters);
        const build = (kept: readonly Item[]) => ({ items: [...kept], total: meta.total, counts, next_cursor: next });
        const fitted = fitItems(items, build);
        const structured: z.infer<typeof output> = fitted.truncated
            ? { ...build(fitted.kept), truncated: true, hint: "use a smaller limit, or narrow by tab, kind or query" }
            : build(fitted.kept);
        return ok(structured, summary(fitted.kept, meta.total, counts));
    },
};
