import { z } from "zod";

import { toolError } from "../../api/errors";
import { fitItems, HARD_CAP_BYTES } from "../../conventions/budget";
import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { clip, untrustedBlock } from "../../conventions/text";
import { conventionsOf, num, ok, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext, ToolDefinition } from "../types";

import { contentFields, contentOf, contentOutput } from "./content";
import {
    documentLabel,
    idInput,
    invoiceIdInput,
    numberOf,
    type Row,
    rowOf,
    SALES_INVOICES_PATH,
    warningsOf,
    warningsOutputFields,
    warningsText,
} from "./shared";

/**
 * `sales_invoice_get` (`docs/mcp.md` §5.12): one document in full. The API counts the read as one
 * customer row (an earlier version is a second one). The payable link never appears: the answer only
 * says whether one exists. The whole answer stays under the hard cap (§6.5): rows of the current document
 * first, then the earlier version's rows, then the latest history events. The address may be typed by the customer on the pay page, so its free-text
 * lines are always wrapped; the members' internal note shows as a flag only.
 */

const INCLUDES = ["history", "version"] as const;
const MAX_EVENTS = 50;
/** Room kept for the latest history events when an earlier version is read with them. */
const HISTORY_RESERVE_BYTES = 4_000;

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
    ...warningsOutputFields,
    /** Only a draft can be changed here. */
    editable_here: z.boolean(),
    updated_at: z.string().nullable(),
    history: z.array(historyOutput).optional(),
    history_truncated: z.boolean().optional(),
    version: contentOutput.extend({ version: z.number(), recorded_at: dateOutput.nullable() }).optional(),
    admin_url: z.string(),
});
type Output = z.infer<typeof output>;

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
        ...warningsOf(row, context),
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
        const withHistory = args.include?.includes("history") === true;
        if (args.version !== undefined) {
            const response = await ctx.api.request<{ data?: Row }>({
                route: "admin.sales_invoices.versions.show",
                method: "GET",
                path: `${path}/versions/${args.version}`,
            });
            const snapshot = rowOf(response.data?.data);
            const version = {
                version: num(snapshot.version) ?? args.version,
                recorded_at: maybeDateOut(text(snapshot.recorded_at), context.timezone),
            };
            const budget = withHistory ? HARD_CAP_BYTES - HISTORY_RESERVE_BYTES : HARD_CAP_BYTES;
            const content = contentOf(snapshot, context, (kept) => ({ ...out, version: { ...kept, ...version } }), budget);
            out.version = { ...content, ...version };
        }
        if (withHistory) {
            const events = await ctx.api.request({
                route: "admin.sales_invoices.events",
                method: "GET",
                path: `${path}/events`,
                query: { limit: MAX_EVENTS },
            });
            const { rows, meta } = readPage<Row>(events.data);
            const history = rows.map((event) => historyOf(event, context));
            const { kept } = fitItems(history, (some) => ({ ...out, history: some, history_truncated: true }), HARD_CAP_BYTES);
            out.history = kept;
            if (meta.total > kept.length) out.history_truncated = true;
        }
        return ok(out, summary(out));
    },
};
