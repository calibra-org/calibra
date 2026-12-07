import { z } from "zod";

import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { clip, untrusted, untrustedLine, untrustedLineOutput, untrustedOutput } from "../../conventions/text";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import { customerEmail, customerName, customerRefInput, CUSTOMERS_PATH, resolveCustomerId, wireStatus } from "./shared";

/**
 * `customer_get` (`docs/mcp.md` §5.5): one customer's profile with contact details, purchase stats
 * and tags (the profile read counts as one customer row). Addresses, recent orders, notes, the
 * timeline and marketing opt-ins on request. Staff notes and timeline note texts come back only with
 * `include_text`, wrapped as untrusted text (§6.10), since they may quote the shopper.
 */

const INCLUDES = ["addresses", "orders", "notes", "timeline", "marketing"] as const;

const input = z
    .object({
        customer: customerRefInput,
        include: z
            .array(z.enum(INCLUDES))
            .max(INCLUDES.length)
            .optional()
            .describe(
                "Extra parts: addresses (آدرس‌ها), orders (سفارش‌های اخیر), notes (یادداشت‌ها), timeline (رویدادها), marketing (رضایت تبلیغاتی).",
            ),
        include_text: z.boolean().optional().describe("Include note texts, wrapped as untrusted data."),
    })
    .strict();

const address = z.object({
    id: z.number(),
    label: untrustedLineOutput,
    name: z.string().nullable(),
    address_1: untrustedLineOutput,
    address_2: untrustedLineOutput,
    city: untrustedLineOutput,
    province: z.string().nullable(),
    postcode: z.string().nullable(),
    phone: z.string().nullable(),
    is_default: z.boolean(),
});

const output = z.object({
    id: z.number(),
    name: z.string(),
    first_name: z.string().nullable(),
    last_name: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    has_account: z.boolean(),
    status: z.string(),
    created_at: dateOutput.nullable(),
    last_seen_at: dateOutput.nullable(),
    tags: z.array(z.object({ id: z.number(), name: z.string() })),
    stats: z.object({
        orders_count: z.number().nullable(),
        total_spent: moneyOutput.nullable(),
        average_order: moneyOutput.nullable(),
        first_order_at: dateOutput.nullable(),
        last_order_at: dateOutput.nullable(),
        days_since_last_order: z.number().nullable(),
    }),
    addresses: z.array(address).optional(),
    recent_orders: z
        .array(
            z.object({
                id: z.number(),
                number: z.number().nullable(),
                status: z.string().nullable(),
                total: moneyOutput.nullable(),
                created_at: dateOutput.nullable(),
                admin_url: z.string(),
            }),
        )
        .optional(),
    favorite_product_id: z.number().nullable().optional(),
    notes: z
        .array(
            z.object({
                id: z.number(),
                author: z.string().nullable(),
                created_at: dateOutput.nullable(),
                text: untrustedOutput.optional(),
            }),
        )
        .optional(),
    timeline: z
        .array(
            z.object({
                kind: z.string(),
                at: dateOutput.nullable(),
                summary: z.string(),
                text: untrustedOutput.optional(),
            }),
        )
        .optional(),
    marketing: z
        .object({ email_opt_in: z.boolean(), sms_opt_in: z.boolean(), phone_call_opt_in: z.boolean() })
        .nullable()
        .optional(),
    admin_url: z.string(),
});
type Output = z.infer<typeof output>;

type Row = Record<string, unknown>;

function rows(value: unknown): Row[] {
    return Array.isArray(value) ? (value as Row[]) : [];
}

/** The untrusted source of a customer address's free-text lines (§6.10). */
const ADDRESS_SOURCE = "customer.address";

function addressOf(row: Row): z.infer<typeof address> {
    return {
        id: num(row.id) ?? 0,
        label: untrustedLine(ADDRESS_SOURCE, text(row.label)),
        name: [text(row.first_name), text(row.last_name)].filter(Boolean).join(" ") || null,
        address_1: untrustedLine(ADDRESS_SOURCE, text(row.address_line_1)),
        address_2: untrustedLine(ADDRESS_SOURCE, text(row.address_line_2)),
        city: untrustedLine(ADDRESS_SOURCE, text(row.city)),
        province: text(row.region_text),
        postcode: text(row.postcode),
        phone: text(row.phone),
        is_default: row.is_default === true,
    };
}

/** The profile as the tool answers it (from `GET /customers/:id`). */
export function profileOf(row: Row, context: ShopContext, adminUrl: string): Output {
    const stats = (row.stats ?? {}) as Row;
    const money = (value: unknown) => maybeMoneyOut(num(value), context.money);
    const date = (value: unknown) => maybeDateOut(text(value), context.timezone);
    const tagItems = rows(row.tag_items).map((tag) => ({ id: num(tag.id) ?? 0, name: text(tag.name) ?? "" }));
    return {
        id: num(row.id) ?? 0,
        name: customerName(row),
        first_name: text(row.first_name),
        last_name: text(row.last_name),
        phone: text(row.phone),
        email: customerEmail(row),
        has_account: num(row.user_id) !== null,
        status: wireStatus(row.status),
        created_at: date(row.created_at),
        last_seen_at: date(row.last_seen_at),
        tags: tagItems,
        stats: {
            orders_count: num(stats.lifetime_order_count ?? row.lifetime_order_count),
            total_spent: money(stats.lifetime_spend_minor ?? row.lifetime_spend_minor),
            average_order: money(stats.average_order_value_minor ?? row.average_order_value_minor),
            first_order_at: date(stats.first_order_at ?? row.first_order_at),
            last_order_at: date(stats.last_order_at ?? row.last_order_at),
            days_since_last_order: num(stats.days_since_last_order ?? row.days_since_last_order),
        },
        admin_url: adminUrl,
    };
}

async function getData(ctx: ToolContext, route: string, path: string, query?: Record<string, string | number>) {
    return optional(async () => {
        const response = await ctx.api.request({ route, method: "GET", path, query });
        return response.data;
    });
}

/** A one-line summary of a timeline event; the free text (a note body, a reason) is never in it. */
function eventSummary(kind: string, payload: Row): string {
    if (kind === "order") return `order #${text(payload.number) ?? "?"} ${text(payload.status) ?? ""}`.trim();
    if (kind === "status") return `status ${text(payload.from) ?? "?"} → ${text(payload.to) ?? "?"}`;
    if (kind === "marketing") return `${text(payload.channel) ?? "?"} opt-in ${payload.opt_in === true ? "on" : "off"}`;
    if (kind === "note") return "staff note";
    return kind;
}

async function addIncludes(
    ctx: ToolContext,
    out: Output,
    row: Row,
    include: ReadonlySet<string>,
    includeText: boolean,
    context: ShopContext,
): Promise<void> {
    const path = `${CUSTOMERS_PATH}/${out.id}`;
    const date = (value: unknown) => maybeDateOut(text(value), context.timezone);
    if (include.has("addresses")) out.addresses = rows(row.addresses).slice(0, 10).map(addressOf);
    const [orders, stats, notes, timeline, marketing] = await Promise.all([
        include.has("orders")
            ? getData(ctx, "admin.customers.timeline", `${path}/timeline`, { types: "order", limit: 10 })
            : null,
        include.has("orders") ? getData(ctx, "admin.customers.stats", `${path}/stats`) : null,
        include.has("notes") ? getData(ctx, "admin.customers.notes.index", `${path}/notes`, { limit: 20 }) : null,
        include.has("timeline")
            ? getData(ctx, "admin.customers.timeline", `${path}/timeline`, {
                  types: includeText ? "order,status,marketing,note" : "order,status,marketing",
                  limit: 30,
              })
            : null,
        include.has("marketing") ? getData(ctx, "admin.customers.marketing.show", `${path}/marketing`) : null,
    ]);
    if (orders !== null) {
        out.recent_orders = readPage<Row>(orders)
            .rows.filter((event) => event.kind === "order")
            .slice(0, 10)
            .map((event) => {
                const payload = (event.payload ?? {}) as Row;
                const id = num(payload.order_id) ?? 0;
                return {
                    id,
                    number: num(payload.number),
                    status: text(payload.status),
                    total: maybeMoneyOut(num(payload.grand_total_minor), context.money),
                    created_at: date(event.occurred_at),
                    admin_url: ctx.adminUrl(adminPath("order", { id })),
                };
            });
    }
    if (stats !== null) {
        const data = ((stats as { data?: Row }).data ?? {}) as Row;
        out.favorite_product_id = num(data.favorite_product_id);
    }
    if (notes !== null) {
        out.notes = readPage<Row>(notes).rows.map((note) => {
            const body = text(note.body);
            const author = (note.author ?? null) as Row | null;
            return {
                id: num(note.id) ?? 0,
                author: text(author?.display_name) ?? text(author?.name),
                created_at: date(note.created_at),
                ...(includeText && body !== null ? { text: untrusted("customer.note", body) } : {}),
            };
        });
    }
    if (timeline !== null) {
        out.timeline = readPage<Row>(timeline)
            .rows.slice(0, 30)
            .map((event) => {
                const kind = text(event.kind) ?? "event";
                const payload = (event.payload ?? {}) as Row;
                const body = kind === "note" ? text(payload.body) : null;
                return {
                    kind,
                    at: date(event.occurred_at),
                    summary: clip(eventSummary(kind, payload), 160),
                    ...(includeText && body !== null ? { text: untrusted("customer.note", body) } : {}),
                };
            });
    }
    if (include.has("marketing")) {
        const data = marketing === null ? null : (((marketing as { data?: Row }).data ?? null) as Row | null);
        out.marketing =
            data === null
                ? null
                : {
                      email_opt_in: data.email_opt_in === true,
                      sms_opt_in: data.sms_opt_in === true,
                      phone_call_opt_in: data.phone_call_opt_in === true,
                  };
    }
}

function summary(out: Output): string {
    const lines = [
        `${out.name} (#${out.id}, ${out.status})${out.phone ? ` ${out.phone}` : ""}${out.email ? ` ${out.email}` : ""}.`,
        `${out.stats.orders_count ?? 0} order(s), spent ${out.stats.total_spent?.display ?? "?"}${out.stats.last_order_at ? `, last ${out.stats.last_order_at.jalali}` : ""}.`,
    ];
    if (out.tags.length > 0) lines.push(`Tags: ${out.tags.map((tag) => tag.name).join("، ")}.`);
    for (const order of (out.recent_orders ?? []).slice(0, 5)) {
        lines.push(`- order #${order.number ?? order.id} ${order.status ?? ""} ${order.total?.display ?? ""}`);
    }
    lines.push(out.admin_url);
    return lines.join("\n");
}

export const customerGet: ToolDefinition<typeof input, typeof output> = {
    name: "customer_get",
    title: "Get a customer",
    description:
        "Get one customer / پروفایل مشتری by id, phone or email: contact details, purchase stats and tags, with addresses, recent orders, notes, timeline and marketing opt-ins on request. Counts as one customer row of the daily limit.",
    toolset: "customers",
    access: "read",
    capability: "customers.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: [
        "admin.customers.index",
        "admin.customers.show",
        "admin.customers.stats",
        "admin.customers.timeline",
        "admin.customers.notes.index",
        "admin.customers.marketing.show",
    ],
    async handler(args, ctx) {
        const id = await resolveCustomerId(ctx, args.customer);
        const context = await conventionsOf(ctx);
        const response = await ctx.api.request<{ data?: Row }>({
            route: "admin.customers.show",
            method: "GET",
            path: `${CUSTOMERS_PATH}/${id}`,
        });
        const row = response.data?.data ?? {};
        const out = profileOf(row, context, ctx.adminUrl(adminPath("customer", { id: num(row.id) ?? id })));
        await addIncludes(ctx, out, row, new Set(args.include ?? []), args.include_text === true, context);
        return ok(out, summary(out));
    },
};
