import { z } from "zod";

import { toolError } from "../../api/errors";
import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { clip, untrustedBlock, untrustedLine, untrustedLineOutput } from "../../conventions/text";
import { conventionsOf, num, ok, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import {
    documentLabel,
    idInput,
    invoiceIdInput,
    numberOf,
    percentOf,
    quantityOf,
    type Row,
    rowOf,
    rowsOf,
    SALES_INVOICES_PATH,
    SHOWN_ROWS,
    warningOutput,
    warningsOf,
    warningsText,
} from "./shared";

/**
 * `sales_invoice_get` (`docs/mcp.md` §5.12): one document in full. The API counts the read as one
 * customer row (an earlier version is a second one). The payable link never appears: the answer only
 * says whether one exists. The address may be typed by the customer on the pay page, so its free-text
 * lines are always wrapped; the members' internal note shows as a flag only.
 */

const INCLUDES = ["history", "version"] as const;
const MAX_EVENTS = 50;
const ADDRESS_SOURCE = "sales_invoice.address";

const input = z
    .object({
        id: invoiceIdInput,
        include: z
            .array(z.enum(INCLUDES))
            .max(INCLUDES.length)
            .optional()
            .describe("Extra parts: history (تاریخچه), version (an earlier version; also give version)."),
        version: idInput
            .optional()
            .describe("Which version to read; the customer sees a new one after each edit of a sent document."),
    })
    .strict();

const discount = z.object({ kind: z.string(), percent: z.number().nullable(), amount: moneyOutput.nullable() });

const contentFields = {
    kind: z.string(),
    buyer: z.object({
        kind: z.string(),
        first_name: z.string().nullable(),
        last_name: z.string().nullable(),
        phone: z.string().nullable(),
        company_name: z.string().nullable(),
        national_code: z.string().nullable(),
        company_national_id: z.string().nullable(),
        economic_code: z.string().nullable(),
        registration_number: z.string().nullable(),
        postal_code: z.string().nullable(),
    }),
    address: z
        .object({
            recipient_name: untrustedLineOutput,
            recipient_phone: z.string().nullable(),
            province: untrustedLineOutput,
            city: untrustedLineOutput,
            address_1: untrustedLineOutput,
            address_2: untrustedLineOutput,
            plaque: untrustedLineOutput,
            unit: untrustedLineOutput,
            postcode: z.string().nullable(),
        })
        .nullable(),
    lines: z.array(
        z.object({
            /** The row's id in the current document; absent in an earlier version. */
            id: z.number().optional(),
            kind: z.string(),
            product_id: z.number().nullable(),
            variation_id: z.number().nullable(),
            name: z.string(),
            sku: z.string().nullable(),
            unit: z.string().nullable(),
            quantity: z.number(),
            unit_price: moneyOutput.nullable(),
            discount,
            tax_percent: z.number().nullable(),
            total: moneyOutput.nullable(),
            note: z.string().nullable(),
        }),
    ),
    lines_truncated: z.boolean().optional(),
    discount,
    shipping: z.object({ mode: z.string(), title: z.string().nullable(), amount: moneyOutput.nullable() }),
    tax_enabled: z.boolean(),
    prices_include_tax: z.boolean(),
    totals: z.object({
        subtotal: moneyOutput.nullable(),
        line_discount: moneyOutput.nullable(),
        discount: moneyOutput.nullable(),
        tax: moneyOutput.nullable(),
        shipping: moneyOutput.nullable(),
        grand_total: moneyOutput.nullable(),
    }),
    notes_customer: z.string().nullable(),
};
const contentOutput = z.object(contentFields);
type Content = z.infer<typeof contentOutput>;

const historyOutput = z.object({
    type: z.string(),
    version: z.number().nullable(),
    actor: z.object({ kind: z.string(), name: z.string().nullable() }),
    at: dateOutput.nullable(),
    changed_fields: z.array(z.string()).optional(),
    grand_total_before: moneyOutput.nullable().optional(),
    grand_total_after: moneyOutput.nullable().optional(),
});

const output = z.object({
    id: z.number(),
    state: z.string(),
    number: z.number().nullable(),
    /** A paid proforma became an invoice; its first number stays here. */
    proforma_number: z.number().nullable(),
    current_version: z.number(),
    customer_id: z.number().nullable(),
    ...contentFields,
    has_internal_note: z.boolean(),
    validity_hours: z.number().nullable(),
    created_at: dateOutput.nullable(),
    sent_at: dateOutput.nullable(),
    expires_at: dateOutput.nullable(),
    paid_at: dateOutput.nullable(),
    cancelled_at: dateOutput.nullable(),
    created_by_ai: z.boolean(),
    link: z.object({ exists: z.boolean(), expires_at: dateOutput.nullable() }),
    views: z.object({ count: z.number(), last_at: dateOutput.nullable() }),
    last_sms: z.object({ status: z.string(), at: dateOutput.nullable() }).nullable(),
    order: z.object({ id: z.number(), number: z.number(), status: z.string(), admin_url: z.string() }).nullable(),
    payment: z.object({ status: z.string(), reason: z.string().nullable(), gateway: z.string().nullable() }).nullable(),
    warnings: z.array(warningOutput),
    /** Only a draft can be changed here. */
    editable_here: z.boolean(),
    updated_at: z.string().nullable(),
    history: z.array(historyOutput).optional(),
    history_truncated: z.boolean().optional(),
    version: contentOutput.extend({ version: z.number(), recorded_at: dateOutput.nullable() }).optional(),
    admin_url: z.string(),
});
type Output = z.infer<typeof output>;

function addressOf(value: unknown): Content["address"] {
    if (typeof value !== "object" || value === null) return null;
    const row = value as Row;
    const wrapped = (key: string) => untrustedLine(ADDRESS_SOURCE, text(row[key]));
    return {
        recipient_name: wrapped("recipient_name"),
        recipient_phone: text(row.recipient_phone),
        province: wrapped("region_text"),
        city: wrapped("city"),
        address_1: wrapped("address_line_1"),
        address_2: wrapped("address_line_2"),
        plaque: wrapped("plaque"),
        unit: wrapped("unit"),
        postcode: text(row.postcode),
    };
}

/** The part of a document the customer sees, from the current document or a version snapshot. */
function contentOf(row: Row, context: ShopContext): Content {
    const money = (value: unknown) => maybeMoneyOut(num(value), context.money);
    const discountOf = (value: unknown) => {
        const stored = rowOf(value);
        const kind = text(stored.kind) ?? "none";
        return {
            kind,
            percent: kind === "percent" ? percentOf(stored.value) : null,
            amount: kind === "fixed" ? money(stored.value) : null,
        };
    };
    const buyer = rowOf(row.buyer);
    const shipping = rowOf(row.shipping);
    const totals = rowOf(row.totals);
    const lines = rowsOf(row.lines);
    const content: Content = {
        kind: text(row.kind) ?? "unknown",
        buyer: {
            kind: text(buyer.kind) ?? "person",
            first_name: text(buyer.first_name),
            last_name: text(buyer.last_name),
            phone: text(buyer.phone),
            company_name: text(buyer.company_name),
            national_code: text(buyer.national_code),
            company_national_id: text(buyer.company_national_id),
            economic_code: text(buyer.economic_code),
            registration_number: text(buyer.registration_number),
            postal_code: text(buyer.postal_code),
        },
        address: addressOf(row.address),
        lines: lines.slice(0, SHOWN_ROWS).map((line) => {
            const id = num(line.id);
            const note = text(line.note);
            return {
                ...(id === null ? {} : { id }),
                kind: text(line.kind) ?? "custom",
                product_id: num(line.product_id),
                variation_id: num(line.variation_id),
                name: clip(text(line.name) ?? "—", 200),
                sku: text(line.sku),
                unit: text(line.unit),
                quantity: quantityOf(line.quantity_milli),
                unit_price: money(line.unit_price),
                discount: discountOf(line.discount),
                tax_percent: percentOf(line.tax_rate_bp),
                total: money(line.total),
                note: note === null ? null : clip(note, 200),
            };
        }),
        discount: discountOf(row.discount),
        shipping: { mode: text(shipping.mode) ?? "none", title: text(shipping.title), amount: money(shipping.amount) },
        tax_enabled: row.tax_enabled === true,
        prices_include_tax: row.prices_include_tax === true,
        totals: {
            subtotal: money(totals.subtotal),
            line_discount: money(totals.line_discount_total),
            discount: money(totals.discount_total),
            tax: money(totals.tax_total),
            shipping: money(totals.shipping_total),
            grand_total: money(totals.grand_total),
        },
        notes_customer: text(row.notes_customer),
    };
    if (lines.length > SHOWN_ROWS) content.lines_truncated = true;
    return content;
}

function historyOf(event: Row, context: ShopContext): z.infer<typeof historyOutput> {
    const actor = rowOf(event.actor);
    const changes = rowOf(rowOf(event.payload).changes);
    const totals = Array.isArray(changes.grand_total) ? changes.grand_total : null;
    const fields = Array.isArray(changes.fields) ? changes.fields.filter((name) => typeof name === "string") : null;
    return {
        type: text(event.type) ?? "unknown",
        version: num(event.version),
        actor: { kind: text(actor.kind) ?? "system", name: text(actor.name) },
        at: maybeDateOut(text(event.occurred_at), context.timezone),
        ...(fields === null ? {} : { changed_fields: fields }),
        ...(totals === null
            ? {}
            : {
                  grand_total_before: maybeMoneyOut(num(totals[0]), context.money),
                  grand_total_after: maybeMoneyOut(num(totals[1]), context.money),
              }),
    };
}

function documentOf(row: Row, context: ShopContext, ctx: ToolContext): Output {
    const date = (value: unknown) => maybeDateOut(text(value), context.timezone);
    const id = num(row.id) ?? 0;
    const link = rowOf(row.link);
    const view = rowOf(row.view);
    const sms = row.last_sms === null || row.last_sms === undefined ? null : rowOf(row.last_sms);
    const payment = row.payment === null || row.payment === undefined ? null : rowOf(row.payment);
    const order = rowOf(row.order);
    const orderId = num(order.id);
    const state = text(row.state) ?? "unknown";
    return {
        id,
        state,
        number: numberOf(row),
        proforma_number: num(row.proforma_number),
        current_version: num(row.version) ?? 1,
        customer_id: num(row.customer_id),
        ...contentOf(row, context),
        has_internal_note: text(row.notes_internal) !== null,
        validity_hours: num(row.validity_hours),
        created_at: date(row.created_at),
        sent_at: date(row.sent_at),
        expires_at: date(row.expires_at),
        paid_at: date(row.paid_at),
        cancelled_at: date(row.cancelled_at),
        created_by_ai: row.created_via === "mcp",
        link: { exists: link.minted === true, expires_at: date(link.expires_at) },
        views: { count: num(view.count) ?? 0, last_at: date(view.last_viewed_at) },
        last_sms:
            sms === null
                ? null
                : { status: text(sms.status) ?? "unknown", at: date(sms.delivered_at ?? sms.sent_at ?? sms.created_at) },
        order:
            orderId === null
                ? null
                : {
                      id: orderId,
                      number: num(order.number) ?? orderId,
                      status: text(order.status) ?? "unknown",
                      admin_url: ctx.adminUrl(adminPath("order", { id: orderId })),
                  },
        payment:
            payment === null
                ? null
                : {
                      status: text(payment.status) ?? "unknown",
                      reason: text(payment.reason),
                      gateway: text(payment.gateway_code),
                  },
        warnings: warningsOf(row, context),
        editable_here: state === "draft",
        updated_at: text(row.updated_at),
        admin_url: ctx.adminUrl(adminPath("salesInvoice", { id })),
    };
}

function summary(out: Output): string {
    const buyer = [out.buyer.company_name, out.buyer.first_name, out.buyer.last_name].filter(Boolean).join(" ");
    const lines = [
        `${documentLabel(out)}, version ${out.current_version}: ${out.totals.grand_total?.display ?? "?"}, ${clip(buyer || "no buyer name", 160)}${out.buyer.phone === null ? "" : ` ${out.buyer.phone}`}.`,
        ...out.lines
            .slice(0, 8)
            .map((line) => `- ${line.quantity} ${line.unit ?? ""} × ${clip(line.name, 80)}: ${line.total?.display ?? "?"}`),
    ];
    if (out.lines.length > 8) lines.push(`… ${out.lines.length - 8} more row(s).`);
    if (out.address?.city) lines.push(`Ship to ${untrustedBlock(out.address.city)}.`);
    if (out.state === "open" && out.expires_at !== null) lines.push(`Payable until ${out.expires_at.display}.`);
    if (out.order !== null) lines.push(`Order #${out.order.number} (${out.order.status}).`);
    const warnings = warningsText(out.warnings);
    if (warnings !== null) lines.push(warnings);
    if (out.version !== undefined) {
        lines.push(`Version ${out.version.version}: ${out.version.totals.grand_total?.display ?? "?"}.`);
    }
    lines.push(
        out.editable_here ? "A draft: can be changed here, sent only in the dashboard." : "Changes only in the dashboard.",
    );
    lines.push(out.admin_url);
    return lines.join("\n");
}

export const salesInvoiceGet: ToolDefinition<typeof input, typeof output> = {
    name: "sales_invoice_get",
    title: "Get a sales invoice",
    description:
        "Get one sales invoice or proforma / جزئیات فاکتور یا پیش‌فاکتور by id: buyer, rows, discounts, tax, shipping, totals, state, payment, order and warnings such as low stock. Optional history and an earlier version. The payment link itself is never shown; a member copies it in the dashboard.",
    toolset: "sales_invoices",
    access: "read",
    capability: "sales_invoices.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.sales_invoices.show", "admin.sales_invoices.versions.show", "admin.sales_invoices.events"],
    async handler(args, ctx) {
        if (args.include?.includes("version") && args.version === undefined) {
            throw toolError("INVALID_INPUT", "Say which version to read.", { field: "version" });
        }
        const context = await conventionsOf(ctx);
        const path = `${SALES_INVOICES_PATH}/${args.id}`;
        const shown = await ctx.api.request<{ data?: Row }>({ route: "admin.sales_invoices.show", method: "GET", path });
        const out = documentOf(rowOf(shown.data?.data), context, ctx);
        if (args.include?.includes("history")) {
            const events = await ctx.api.request({
                route: "admin.sales_invoices.events",
                method: "GET",
                path: `${path}/events`,
                query: { limit: MAX_EVENTS },
            });
            const { rows, meta } = readPage<Row>(events.data);
            out.history = rows.map((event) => historyOf(event, context));
            if (meta.total > rows.length) out.history_truncated = true;
        }
        if (args.version !== undefined) {
            const response = await ctx.api.request<{ data?: Row }>({
                route: "admin.sales_invoices.versions.show",
                method: "GET",
                path: `${path}/versions/${args.version}`,
            });
            const snapshot = rowOf(response.data?.data);
            out.version = {
                ...contentOf(snapshot, context),
                version: num(snapshot.version) ?? args.version,
                recorded_at: maybeDateOut(text(snapshot.recorded_at), context.timezone),
            };
        }
        return ok(out, summary(out));
    },
};
