import { z } from "zod";

import { adminPath } from "../../conventions/links";
import { stableUuid } from "../../lib/uuid";
import { conventionsOf, num, ok, optional, requestIdInput, shopOf } from "../common";
import type { ToolDefinition } from "../types";

import {
    discountBody,
    discountInput,
    documentLabel,
    idInput,
    linesBody,
    MAX_ROWS,
    newLineInput,
    NEXT_STEP,
    percentOf,
    type Row,
    rowOf,
    SALES_INVOICES_PATH,
    shippingBody,
    shippingInput,
    warningsOf,
    writeOutputFields,
    writtenOf,
    writtenText,
} from "./shared";

/**
 * `sales_invoice_create_draft` (`docs/mcp.md` §5.12): a new draft. `request_id` becomes the API's
 * `client_ref`, so a retry answers the first draft. That ref never expires, while the API's check that a retry has the
 * same body does (24 hours), so an API answer of 200 (an existing document, whatever it holds or became)
 * is told apart from 201 and never reported as saved. The API stores the buyer as typed and never looks
 * them up, and a `customer_id` only links that customer (no identity oracle through drafts). The
 * shop's defaults are read afterwards so the merchant hears which tax and validity the draft got.
 */

const input = z
    .object({
        kind: z
            .enum(["proforma", "invoice"])
            .describe("proforma (پیش‌فاکتور: an offer, becomes an invoice once paid) or invoice (فاکتور). Fixed after creation."),
        customer_id: idInput
            .optional()
            .describe("Links an existing customer (from customers_search). It copies no details: give buyer too."),
        buyer: z
            .object({
                first_name: z.string().trim().min(1).max(80).optional(),
                last_name: z.string().trim().min(1).max(80).optional(),
                phone: z.string().trim().min(4).max(32).optional().describe("Mobile, any digits or prefix; needed to send."),
            })
            .strict()
            .optional()
            .describe("Who it is for (خریدار)."),
        lines: z.array(newLineInput).min(1).max(MAX_ROWS).describe("The rows (ردیف‌ها), in order."),
        discount: discountInput.optional(),
        shipping: shippingInput.optional(),
        notes_customer: z
            .string()
            .trim()
            .min(1)
            .max(1_000)
            .optional()
            .describe("Printed for the customer; no phone numbers, emails or outside links."),
        request_id: requestIdInput,
    })
    .strict();

const output = z.object({
    ...writeOutputFields,
    /** `false`: the `request_id` had already made `invoice`, and this call saved nothing. */
    created: z.boolean(),
    /** What the invoice settings filled in; `null` when they could not be read or nothing was created. */
    defaults: z
        .object({
            tax_percent: z.number().nullable(),
            prices_include_tax: z.boolean(),
            validity_hours: z.number().nullable(),
        })
        .nullable(),
});

/** The draft's tax and validity in words: `defaults.tax_percent` is `null` when the shop adds no tax. */
function defaultsText(defaults: z.infer<typeof output>["defaults"]): string {
    if (defaults === null) return "";
    const included = defaults.prices_include_tax ? "included in prices" : "added to prices";
    const tax = defaults.tax_percent === null ? "no tax" : `${defaults.tax_percent}% tax ${included}`;
    return ` Shop defaults: ${tax}, payable for ${defaults.validity_hours ?? "?"} hours after sending.`;
}

/** What a person does next with a document an earlier call made: only a draft is still unsent. */
function existingNextStep(state: string): string {
    if (state === "draft") return NEXT_STEP;
    return `This document is no longer a draft (${state}); it changes only in the Raayti dashboard (admin_url).`;
}

export const salesInvoiceCreateDraft: ToolDefinition<typeof input, typeof output> = {
    name: "sales_invoice_create_draft",
    title: "Draft a sales invoice",
    description:
        "Draft a sales invoice or proforma / ساخت پیش‌نویس فاکتور یا پیش‌فاکتور with catalog products and free rows, discount, shipping and a note (money needs a unit). It is only a draft: a shop member reviews and sends it in the dashboard; it cannot be sent, texted or shared from here. Pass request_id: reuse it only to retry the same draft, and use a new one for every new document (created: false means the id was already used and nothing was saved).",
    toolset: "sales_invoices",
    access: "write",
    capability: "sales_invoices.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.sales_invoices.store", "admin.settings.sales_invoices.show"],
    async handler(args, ctx) {
        const body: Row = {
            client_ref: stableUuid(`sales-invoice:${ctx.grant.id}:${args.request_id ?? ctx.toolCallId}`),
            kind: args.kind,
            lines: linesBody(args.lines),
        };
        if (args.customer_id !== undefined) body.customer_id = args.customer_id;
        if (args.buyer !== undefined) body.buyer = args.buyer;
        if (args.discount !== undefined) body.discount = discountBody(args.discount, "discount");
        if (args.shipping !== undefined) body.shipping = shippingBody(args.shipping);
        if (args.notes_customer !== undefined) body.notes_customer = args.notes_customer;

        const context = await conventionsOf(ctx);
        const created = await ctx.api.request<{ data?: Row }>({
            route: "admin.sales_invoices.store",
            method: "POST",
            path: SALES_INVOICES_PATH,
            body,
        });
        const document = rowOf(created.data?.data);
        const invoice = writtenOf(document, context);
        const warned = warningsOf(document, context);
        const adminUrl = ctx.adminUrl(adminPath("salesInvoice", { id: invoice.id }));
        const shop = shopOf(ctx.grant);
        if (created.status !== 201) {
            const nextStep = existingNextStep(invoice.state);
            const head = `Nothing new was saved: this request_id already made ${documentLabel(invoice)}, id ${invoice.id}, shown here. For another document, call again with a new request_id.`;
            return ok(
                { invoice, created: false, ...warned, next_step: nextStep, admin_url: adminUrl, shop, defaults: null },
                writtenText(head, invoice, warned.warnings, adminUrl, nextStep),
            );
        }
        const settings = await optional(() =>
            ctx.api.request<{ data?: Row }>({
                route: "admin.settings.sales_invoices.show",
                method: "GET",
                path: "/api/v1/admin/settings/sales-invoices",
            }),
        );
        const values = settings === null ? null : rowOf(settings.data?.data);
        const defaults =
            values === null
                ? null
                : {
                      tax_percent: values.tax_enabled === true ? percentOf(values.tax_rate_bp) : null,
                      prices_include_tax: values.prices_include_tax === true,
                      validity_hours: num(values.validity_hours),
                  };
        const head = `${documentLabel(invoice)} saved, id ${invoice.id}.${defaultsText(defaults)}`;
        return ok(
            { invoice, created: true, ...warned, next_step: NEXT_STEP, admin_url: adminUrl, shop, defaults },
            writtenText(head, invoice, warned.warnings, adminUrl),
        );
    },
};
