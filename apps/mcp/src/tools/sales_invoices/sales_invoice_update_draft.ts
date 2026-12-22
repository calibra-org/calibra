import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { conventionsOf, ok, shopOf, text } from "../common";
import type { ToolDefinition } from "../types";

import { contentOf } from "./content";
import {
    discountBody,
    discountInput,
    documentLabel,
    invoiceIdInput,
    lineInput,
    linesBody,
    MAX_ROWS,
    NEXT_STEP,
    type Row,
    rowOf,
    rowsOf,
    SALES_INVOICES_PATH,
    shippingBody,
    shippingInput,
    warningsOf,
    writeOutputFields,
    writtenOf,
    writtenText,
} from "./shared";

/**
 * `sales_invoice_update_draft` (`docs/mcp.md` §5.12): change a draft. The API refuses a sent document
 * (`E_MCP_DRAFT_ONLY`) and a new buyer mobile once the draft has a customer. It takes the row list
 * whole and resets what a row leaves out, and a shipping block the same way, so a change of rows,
 * or of the shipping amount alone, reads the draft first (one counted customer row), fills in what the
 * call left out, and saves against the `updated_at` it read.
 */

const CHANGES = ["buyer", "lines", "discount", "shipping", "notes_customer"] as const;

const input = z
    .object({
        id: invoiceIdInput,
        updated_at: z
            .string()
            .min(1)
            .max(40)
            .optional()
            .describe("The updated_at sales_invoice_get returned (refuses a stale edit)."),
        buyer: z
            .object({
                first_name: z.string().trim().min(1).max(80).nullable().optional(),
                last_name: z.string().trim().min(1).max(80).nullable().optional(),
                phone: z.string().trim().min(4).max(32).nullable().optional(),
            })
            .strict()
            .optional()
            .describe("Only the fields to change; null clears one. The phone is fixed once a customer is linked."),
        lines: z
            .array(lineInput)
            .max(MAX_ROWS)
            .optional()
            .describe("The whole new row list in order: a row you leave out is removed. Keep a row with { id }."),
        discount: discountInput.nullable().optional().describe("Discount on the whole document; null removes it."),
        shipping: shippingInput
            .nullable()
            .optional()
            .describe(
                "null removes shipping and the delivery address. An amount without a title keeps the draft's title and shipping method; a title replaces them with a typed cost.",
            ),
        notes_customer: z
            .string()
            .trim()
            .max(1_000)
            .nullable()
            .optional()
            .describe("Printed for the customer; no phone numbers, emails or outside links."),
    })
    .strict();

const output = z.object({ ...writeOutputFields, changed: z.boolean() });

export const salesInvoiceUpdateDraft: ToolDefinition<typeof input, typeof output> = {
    name: "sales_invoice_update_draft",
    title: "Change a sales invoice draft",
    description:
        "Change a draft sales invoice or proforma / ویرایش پیش‌نویس فاکتور: buyer name, rows, discount, shipping, customer note (money needs a unit). Drafts only: a sent, paid or cancelled document and its kind change only in the dashboard. Read it first with sales_invoice_get when you change rows.",
    toolset: "sales_invoices",
    access: "write",
    capability: "sales_invoices.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.sales_invoices.show", "admin.sales_invoices.update"],
    async handler(args, ctx) {
        if (CHANGES.every((field) => args[field] === undefined)) {
            throw toolError("INVALID_INPUT", "Give at least one field to change.", { field: "id" });
        }
        const path = `${SALES_INVOICES_PATH}/${args.id}`;
        const adminUrl = ctx.adminUrl(adminPath("salesInvoice", { id: args.id }));
        const context = await conventionsOf(ctx);
        const body: Row = {};
        if (args.updated_at !== undefined) body.expected_updated_at = args.updated_at;
        if (args.buyer !== undefined) body.buyer = args.buyer;
        if (args.discount !== undefined) body.discount = discountBody(args.discount, "discount");
        if (args.notes_customer !== undefined) body.notes_customer = args.notes_customer;
        const amountOnly = args.shipping !== undefined && args.shipping !== null && args.shipping.title === undefined;
        let stored: Row = {};
        if (args.lines !== undefined || amountOnly) {
            const shown = await ctx.api.request<{ data?: Row }>({ route: "admin.sales_invoices.show", method: "GET", path });
            stored = rowOf(shown.data?.data);
            const readAt = args.updated_at ?? text(stored.updated_at);
            if (readAt !== null) body.expected_updated_at = readAt;
        }
        if (args.shipping !== undefined) body.shipping = shippingBody(args.shipping, rowOf(stored.shipping));
        if (args.lines !== undefined) {
            const storedLines = rowsOf(stored.lines);
            if (contentOf(stored, context).lines_truncated === true) {
                throw toolError(
                    "NOT_AVAILABLE_OVER_AI",
                    `The draft's ${storedLines.length} rows are more than an answer lists; they change in the dashboard.`,
                    { field: "lines", admin_url: adminUrl },
                );
            }
            body.lines = linesBody(args.lines, storedLines);
        }

        const saved = await ctx.api.request<{ data?: Row; changed?: unknown }>({
            route: "admin.sales_invoices.update",
            method: "PUT",
            path,
            body,
        });
        const document = rowOf(saved.data?.data);
        const changed = saved.data?.changed === true;
        const invoice = writtenOf(document, context);
        const warned = warningsOf(document, context);
        const head = `${documentLabel(invoice)}: ${changed ? "draft updated." : "it already had these values; nothing changed."}`;
        return ok(
            { invoice, changed, ...warned, next_step: NEXT_STEP, admin_url: adminUrl, shop: shopOf(ctx.grant) },
            writtenText(head, invoice, warned.warnings, adminUrl),
        );
    },
};
