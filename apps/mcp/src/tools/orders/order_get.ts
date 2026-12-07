import { z } from "zod";

import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { clip, untrusted, untrustedBlock, untrustedLine, untrustedLineOutput, untrustedOutput } from "../../conventions/text";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import { canMarkShipped, isPaid, nextStatuses, ORDERS_PATH, orderRefInput, resolveOrderId } from "./shared";

/**
 * `order_get` (`docs/mcp.md` §5.4): one order in full: lines, fees, shipping, coupons, totals, both
 * addresses with contact details, payment, shipment, and the status moves open to the connection.
 * The read is counted as one customer row (route policy `count`). The shopper's order note comes
 * back only with `include_text`, wrapped as untrusted text (§6.10); so do staff notes, which may
 * quote the shopper.
 */

const INCLUDES = ["notes", "history", "refunds", "customer_stats", "payment_attempts"] as const;
const MAX_LINES = 60;

const input = z
    .object({
        order: orderRefInput,
        include: z
            .array(z.enum(INCLUDES))
            .max(INCLUDES.length)
            .optional()
            .describe(
                "Extra parts: notes (یادداشت‌ها), history (تاریخچه وضعیت), refunds (بازپرداخت‌ها), customer_stats (سابقه خرید مشتری), payment_attempts (تلاش‌های پرداخت).",
            ),
        include_text: z
            .boolean()
            .optional()
            .describe("Include the shopper's order note and the note texts, wrapped as untrusted data."),
    })
    .strict();

const address = z.object({
    first_name: z.string().nullable(),
    last_name: z.string().nullable(),
    company: untrustedLineOutput,
    address_1: untrustedLineOutput,
    address_2: untrustedLineOutput,
    city: untrustedLineOutput,
    province: z.string().nullable(),
    postcode: z.string().nullable(),
    plaque: untrustedLineOutput,
    unit: untrustedLineOutput,
    country: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
});

const line = z.object({
    id: z.number(),
    product_id: z.number().nullable(),
    variation_id: z.number().nullable(),
    name: z.string(),
    variant: z.string().nullable(),
    sku: z.string().nullable(),
    quantity: z.number(),
    price: moneyOutput.nullable(),
    total: moneyOutput.nullable(),
});

const output = z.object({
    id: z.number(),
    number: z.number(),
    status: z.string(),
    paid: z.boolean(),
    payment_status: z.string().nullable(),
    created_at: dateOutput.nullable(),
    paid_at: dateOutput.nullable(),
    completed_at: dateOutput.nullable(),
    customer: z.object({
        id: z.number().nullable(),
        name: z.string(),
        phone: z.string().nullable(),
        email: z.string().nullable(),
        is_guest: z.boolean(),
    }),
    billing_email: z.string().nullable(),
    lines: z.array(line),
    lines_truncated: z.boolean().optional(),
    shipping_lines: z.array(z.object({ title: z.string().nullable(), total: moneyOutput.nullable() })),
    fees: z.array(z.object({ name: z.string().nullable(), total: moneyOutput.nullable() })),
    coupons: z.array(z.object({ code: z.string(), discount: moneyOutput.nullable() })),
    totals: z.object({
        items: moneyOutput.nullable(),
        shipping: moneyOutput.nullable(),
        fees: moneyOutput.nullable(),
        discount: moneyOutput.nullable(),
        tax: moneyOutput.nullable(),
        total: moneyOutput.nullable(),
        refunded: moneyOutput.nullable(),
    }),
    billing_address: address.nullable(),
    shipping_address: address.nullable(),
    payment: z.object({
        method: z.string().nullable(),
        method_code: z.string().nullable(),
        transaction_id: z.string().nullable(),
    }),
    shipment: z
        .object({ carrier: z.string().nullable(), tracking_number: z.string().nullable(), shipped_at: dateOutput.nullable() })
        .nullable(),
    delivery_slot: z.record(z.string(), z.unknown()).nullable(),
    allowed_next_statuses: z.array(z.string()),
    can_mark_shipped: z.boolean(),
    has_note: z.boolean(),
    customer_note: untrustedOutput.optional(),
    notes: z
        .array(
            z.object({
                id: z.number(),
                visibility: z.string(),
                author: z.string().nullable(),
                created_at: dateOutput.nullable(),
                text: untrustedOutput.optional(),
            }),
        )
        .optional(),
    history: z
        .array(
            z.object({
                from: z.string().nullable(),
                to: z.string().nullable(),
                reason: z.string().nullable(),
                at: dateOutput.nullable(),
            }),
        )
        .optional(),
    refunds: z
        .array(
            z.object({
                id: z.number(),
                amount: moneyOutput.nullable(),
                reason: z.string().nullable(),
                state: z.string().nullable(),
                created_at: dateOutput.nullable(),
            }),
        )
        .optional(),
    customer_stats: z
        .object({
            orders_count: z.number().nullable(),
            paid_total: moneyOutput.nullable(),
            average_order: moneyOutput.nullable(),
            first_order_at: dateOutput.nullable(),
        })
        .nullable()
        .optional(),
    payment_attempts: z
        .array(
            z.object({
                id: z.number(),
                gateway: z.string().nullable(),
                status: z.string().nullable(),
                amount: moneyOutput.nullable(),
                reference: z.string().nullable(),
                error: z.string().nullable(),
                created_at: dateOutput.nullable(),
            }),
        )
        .optional(),
    admin_url: z.string(),
});
type Output = z.infer<typeof output>;

type Row = Record<string, unknown>;

function rows(value: unknown): Row[] {
    return Array.isArray(value) ? (value as Row[]) : [];
}

function nullableNum(value: unknown): number | null {
    return num(value);
}

/** The untrusted source of an order address's free-text lines (§6.10). */
const ADDRESS_SOURCE = "order.address";

function addressOf(value: unknown): z.infer<typeof address> | null {
    if (typeof value !== "object" || value === null) return null;
    const row = value as Row;
    return {
        first_name: text(row.first_name),
        last_name: text(row.last_name),
        company: untrustedLine(ADDRESS_SOURCE, text(row.company)),
        address_1: untrustedLine(ADDRESS_SOURCE, text(row.address_line_1)),
        address_2: untrustedLine(ADDRESS_SOURCE, text(row.address_line_2)),
        city: untrustedLine(ADDRESS_SOURCE, text(row.city)),
        province: text(row.region_text),
        postcode: text(row.postcode),
        plaque: untrustedLine(ADDRESS_SOURCE, text(row.plaque)),
        unit: untrustedLine(ADDRESS_SOURCE, text(row.unit)),
        country: text(row.country),
        phone: text(row.phone),
        email: text(row.email),
    };
}

function customerOf(row: Row): Output["customer"] {
    const customer = (row.customer ?? null) as Row | null;
    const billing = (row.billing_address ?? null) as Row | null;
    const shipping = (row.shipping_address ?? null) as Row | null;
    const fromCustomer = [text(customer?.first_name), text(customer?.last_name)].filter(Boolean).join(" ");
    const fromAddress = [text(billing?.first_name), text(billing?.last_name)].filter(Boolean).join(" ");
    return {
        id: num(row.customer_id) ?? num(customer?.id),
        name: clip(fromCustomer || fromAddress || "—", 120),
        phone: text(customer?.phone) ?? text(billing?.phone) ?? text(shipping?.phone),
        email: text(customer?.email) ?? text(row.billing_email) ?? text(billing?.email),
        is_guest: row.is_guest === true || (row.customer_id ?? null) === null,
    };
}

function shipmentOf(value: unknown, context: ShopContext): Output["shipment"] {
    if (typeof value !== "object" || value === null) return null;
    const row = value as Row;
    return {
        carrier: text(row.carrier),
        tracking_number: text(row.tracking_number),
        shipped_at: maybeDateOut(text(row.shipped_at), context.timezone),
    };
}

/** The order detail as the tool answers it. */
export function orderOut(row: Row, context: ShopContext, adminUrl: string, includeText: boolean): Output {
    const id = num(row.id) ?? 0;
    const money = (value: unknown) => maybeMoneyOut(nullableNum(value), context.money);
    const totals = (row.totals ?? {}) as Row;
    const status = text(row.status) ?? "unknown";
    const paid = isPaid(row);
    const payment = (row.payment ?? {}) as Row;
    const allLines = rows(row.line_items);
    const note = text(row.customer_note);
    const out: Output = {
        id,
        number: num(row.order_number) ?? id,
        status,
        paid,
        payment_status: text(row.payment_status),
        created_at: maybeDateOut(text(row.created_at), context.timezone),
        paid_at: maybeDateOut(text(row.date_paid_at), context.timezone),
        completed_at: maybeDateOut(text(row.date_completed_at), context.timezone),
        customer: customerOf(row),
        billing_email: text(row.billing_email),
        lines: allLines.slice(0, MAX_LINES).map((entry) => ({
            id: num(entry.id) ?? 0,
            product_id: num(entry.product_id),
            variation_id: num(entry.variation_id),
            name: clip(text(entry.name) ?? "—", 200),
            variant: text(entry.variant_label),
            sku: text(entry.sku),
            quantity: num(entry.quantity) ?? 0,
            price: money(entry.price),
            total: money(entry.total),
        })),
        shipping_lines: rows(row.shipping_lines).map((entry) => ({ title: text(entry.title), total: money(entry.total) })),
        fees: rows(row.fee_lines).map((entry) => ({ name: text(entry.name), total: money(entry.total) })),
        coupons: rows(row.coupon_lines).map((entry) => ({ code: text(entry.code) ?? "", discount: money(entry.discount) })),
        totals: {
            items: money(totals.items_total ?? row.items_total),
            shipping: money(totals.shipping_total ?? row.shipping_total),
            fees: money(totals.fees_total),
            discount: money(totals.discount_total ?? row.discount_total),
            tax: money(totals.tax_total ?? row.tax_total),
            total: money(totals.grand_total ?? row.grand_total),
            refunded: money(row.refunded_total),
        },
        billing_address: addressOf(row.billing_address),
        shipping_address: addressOf(row.shipping_address),
        payment: {
            method: text(payment.method_title) ?? text(row.payment_method_title),
            method_code: text(payment.method_code) ?? text(row.payment_method_code),
            transaction_id: text(payment.transaction_id),
        },
        shipment: shipmentOf(row.shipping_info, context),
        delivery_slot: typeof row.delivery_slot === "object" && row.delivery_slot !== null ? (row.delivery_slot as Row) : null,
        allowed_next_statuses: nextStatuses(status, paid),
        can_mark_shipped: canMarkShipped({ status, paid, paymentMethod: text(payment.method_code) }),
        has_note: note !== null,
        admin_url: adminUrl,
    };
    if (allLines.length > MAX_LINES) out.lines_truncated = true;
    if (includeText && note !== null) out.customer_note = untrusted("order.customer_note", note);
    return out;
}

async function listOf(ctx: ToolContext, route: string, path: string, query: Record<string, string | number | string[]>) {
    return optional(async () => {
        const response = await ctx.api.request({ route, method: "GET", path, query });
        return readPage<Row>(response.data).rows;
    });
}

function actorName(value: unknown): string | null {
    if (typeof value !== "object" || value === null) return null;
    const actor = value as Row;
    return text(actor.name) ?? text(actor.display_name);
}

/** A refund's state: the gateway's verdict when it was sent to one, else whether it was processed. */
function refundState(gateway: Row | null, processedAt: string | null): string | null {
    if (gateway !== null && typeof gateway.ok === "boolean") return gateway.ok ? "gateway_ok" : "gateway_failed";
    return processedAt === null ? null : "processed";
}

async function addIncludes(
    ctx: ToolContext,
    out: Output,
    include: ReadonlySet<string>,
    includeText: boolean,
    context: ShopContext,
): Promise<void> {
    const orderPath = `${ORDERS_PATH}/${out.id}`;
    const money = (value: unknown) => maybeMoneyOut(num(value), context.money);
    const date = (value: unknown) => maybeDateOut(text(value), context.timezone);
    const [notes, history, refunds, stats, attempts] = await Promise.all([
        include.has("notes") ? listOf(ctx, "admin.orders.notes.index", `${orderPath}/notes`, { limit: 20 }) : null,
        include.has("history") ? listOf(ctx, "admin.orders.history.index", `${orderPath}/history`, { limit: 30 }) : null,
        include.has("refunds") ? listOf(ctx, "admin.orders.refunds.index", `${orderPath}/refunds`, { limit: 20 }) : null,
        include.has("customer_stats")
            ? optional(async () => {
                  const response = await ctx.api.request<{ data?: Row }>({
                      route: "admin.orders.customerStats",
                      method: "GET",
                      path: `${orderPath}/customer-stats`,
                  });
                  return response.data?.data ?? null;
              })
            : null,
        include.has("payment_attempts")
            ? listOf(ctx, "admin.payment_attempts.index", "/api/v1/admin/payment-attempts", {
                  "filter[]": [`order_id:eq:${out.id}`],
                  limit: 20,
              })
            : null,
    ]);
    if (notes !== null) {
        out.notes = notes.map((note) => {
            const body = text(note.body);
            return {
                id: num(note.id) ?? 0,
                visibility: text(note.visibility) ?? "internal",
                author: actorName(note.actor),
                created_at: date(note.created_at),
                ...(includeText && body !== null ? { text: untrusted("order.note", body) } : {}),
            };
        });
    }
    if (history !== null) {
        out.history = history.map((entry) => ({
            from: text(entry.from_status),
            to: text(entry.to_status),
            reason: text(entry.reason) === null ? null : clip(text(entry.reason)!, 300),
            at: date(entry.occurred_at),
        }));
    }
    if (refunds !== null) {
        out.refunds = refunds.map((refund) => {
            const gateway = (refund.gateway_refund ?? null) as Row | null;
            return {
                id: num(refund.id) ?? 0,
                amount: money(refund.amount_minor),
                reason: text(refund.reason) === null ? null : clip(text(refund.reason)!, 300),
                state: refundState(gateway, text(refund.processed_at)),
                created_at: date(refund.created_at),
            };
        });
    }
    if (include.has("customer_stats")) {
        out.customer_stats =
            stats === null
                ? null
                : {
                      orders_count: num(stats.orders_count),
                      paid_total: money(stats.paid_total_minor),
                      average_order: money(stats.average_order_value_minor),
                      first_order_at: date(stats.first_order_at),
                  };
    }
    if (attempts !== null) {
        out.payment_attempts = attempts.map((attempt) => ({
            id: num(attempt.id) ?? 0,
            gateway: text(attempt.gateway_code),
            status: text(attempt.status),
            amount: money(attempt.amount_minor),
            reference: text(attempt.reference_id),
            error: text(attempt.error_message) === null ? null : clip(text(attempt.error_message)!, 200),
            created_at: date(attempt.created_at),
        }));
    }
}

function summary(out: Output): string {
    const lines = [
        `Order #${out.number} (${out.status}${out.paid ? ", paid" : ", unpaid"}): ${out.totals.total?.display ?? "?"}, ${out.customer.name}${out.customer.phone ? ` ${out.customer.phone}` : ""}.`,
        ...out.lines
            .slice(0, 8)
            .map((entry) => `- ${entry.quantity} × ${entry.name}${entry.variant ? ` (${entry.variant})` : ""}`),
    ];
    if (out.lines.length > 8) lines.push(`… ${out.lines.length - 8} more line(s).`);
    if (out.shipping_address?.city) lines.push(`Ship to ${untrustedBlock(out.shipping_address.city)}.`);
    if (out.shipment?.tracking_number) lines.push(`Shipped: ${out.shipment.carrier ?? ""} ${out.shipment.tracking_number}.`);
    lines.push(
        `Next statuses: ${out.allowed_next_statuses.join(", ") || "none"}${out.can_mark_shipped ? "; can mark shipped" : ""}.`,
    );
    if (out.customer_note !== undefined) lines.push(`Customer note: ${untrustedBlock(out.customer_note)}`);
    lines.push(out.admin_url);
    return lines.join("\n");
}

export const orderGet: ToolDefinition<typeof input, typeof output> = {
    name: "order_get",
    title: "Get an order",
    description:
        "Get one order / جزئیات سفارش by id or number: lines, totals, addresses and contact details, payment, shipment and the statuses it can move to. Optional notes, status history, refunds, the customer's purchase stats and payment attempts.",
    toolset: "orders",
    access: "read",
    capability: "orders.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: [
        "admin.orders.index",
        "admin.orders.show",
        "admin.orders.notes.index",
        "admin.orders.history.index",
        "admin.orders.refunds.index",
        "admin.orders.customerStats",
        "admin.payment_attempts.index",
    ],
    async handler(args, ctx) {
        const id = await resolveOrderId(ctx, args.order);
        const context = await conventionsOf(ctx);
        const response = await ctx.api.request<{ data?: Row }>({
            route: "admin.orders.show",
            method: "GET",
            path: `${ORDERS_PATH}/${id}`,
        });
        const row = response.data?.data ?? {};
        const includeText = args.include_text === true;
        const out = orderOut(row, context, ctx.adminUrl(adminPath("order", { id: num(row.id) ?? id })), includeText);
        await addIncludes(ctx, out, new Set(args.include ?? []), includeText, context);
        return ok(out, summary(out));
    },
};
