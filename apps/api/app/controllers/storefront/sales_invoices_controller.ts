import type { HttpContext } from "@adonisjs/core/http";

import { SalesInvoiceError } from "#exceptions/sales_invoice_error";
import { sendPdf } from "#services/pdf/document_files";
import { salesInvoiceByToken } from "#services/sales_invoices/links";
import { paySalesInvoice } from "#services/sales_invoices/payment";
import { salesInvoicePdf } from "#services/sales_invoices/pdf";
import { addSalesInvoiceAddress, publicSalesInvoice, recordSalesInvoiceView } from "#services/sales_invoices/public_view";
import { chargeUnknownSalesInvoice } from "#start/limiter";
import {
    publicSalesInvoiceAddressValidator,
    publicSalesInvoicePayValidator,
    publicSalesInvoiceViewValidator,
} from "#validators/storefront/sales_invoice_validator";

/**
 * A sales invoice through its link (`docs/invoices.md` §5.2): the customer reads it, adds a missing
 * delivery address once, and pays. The token is the only credential, so nothing here is cached, and an
 * unknown, rotated or draft link is one identical 404. Called by the shop's web server only (Caddy
 * refuses the path on the public API host).
 */
export default class StorefrontSalesInvoicesController {
    /** Financial, personal and addressed by a secret: never stored, never indexed. */
    private open(ctx: HttpContext): string {
        ctx.response.header("Cache-Control", "private, no-store");
        ctx.response.header("X-Robots-Tag", "noindex");
        return String(ctx.params.token ?? "");
    }

    /** `GET /api/v1/storefront/sales-invoices/{token}`. Writes nothing. */
    async show(ctx: HttpContext) {
        const token = this.open(ctx);
        try {
            return { data: await publicSalesInvoice(await salesInvoiceByToken(token), ctx.i18n.locale) };
        } catch (error) {
            if (error instanceof SalesInvoiceError && error.status === 404) await chargeUnknownSalesInvoice(ctx);
            throw error;
        }
    }

    /** `POST …/view` — the page's beacon once a person has it open. Always 204 for a known link. */
    async view(ctx: HttpContext) {
        const token = this.open(ctx);
        const { version } = await ctx.request.validateUsing(publicSalesInvoiceViewValidator);
        await recordSalesInvoiceView(token, version, ctx.request.header("user-agent"));
        return ctx.response.noContent();
    }

    /** `POST …/address` — fill once; answers the document, its version unchanged. */
    async address(ctx: HttpContext) {
        const token = this.open(ctx);
        const payload = await ctx.request.validateUsing(publicSalesInvoiceAddressValidator);
        const invoice = await addSalesInvoiceAddress(ctx, token, payload);
        return { data: await publicSalesInvoice(invoice, ctx.i18n.locale) };
    }

    /**
     * `POST …/pay` — starts (or replays) a payment. Outcomes that must be kept answer 200 with an
     * `outcome`; refusals that write nothing are 4xx (§4.4).
     */
    async pay(ctx: HttpContext) {
        const token = this.open(ctx);
        const payload = await ctx.request.validateUsing(publicSalesInvoicePayValidator);
        const key = ctx.request.header("idempotency-key")?.trim();
        return {
            data: await paySalesInvoice({
                token,
                gatewayId: payload.payment_gateway_id,
                expectedVersion: payload.expected_version,
                idempotencyKey: key ? key : null,
            }),
        };
    }

    /** `GET …/pdf` — the document as a file, in every state its link shows. */
    async pdf(ctx: HttpContext) {
        const token = this.open(ctx);
        const pdf = await salesInvoicePdf(await salesInvoiceByToken(token), {
            audience: "link",
            requestId: ctx.request.id() ?? "",
        });
        ctx.response.header("Content-Disposition", `attachment; filename="${pdf.filename}"`);
        return sendPdf(ctx, pdf.body);
    }
}
