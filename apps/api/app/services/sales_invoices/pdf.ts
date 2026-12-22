import logger from "@adonisjs/core/services/logger";
import { qrSvg } from "@raayti/invoicing/qr";

import { salesInvoiceError } from "#exceptions/sales_invoice_error";
import type SalesInvoice from "#models/sales_invoice";
import { PdfRenderError } from "#services/pdf/gotenberg_client";
import { pdfRenderer } from "#services/pdf/renderer";
import { addressRegionName } from "#services/sales_invoices/address_region";
import { shopDocumentAssets } from "#services/sales_invoices/document_assets";
import { renderSalesInvoiceHtml, type SalesInvoicePdfTemplate } from "#services/sales_invoices/document_html";
import {
    type ContentSnapshot,
    contentSnapshot,
    salesInvoiceDocumentView,
    storedComputation,
    storedContent,
} from "#services/sales_invoices/document_view";
import { displayState } from "#services/sales_invoices/invoice_rules";
import { salesInvoiceLines } from "#services/sales_invoices/invoice_service";
import { readSalesInvoiceSettings } from "#services/sales_invoices/invoice_settings";
import { lineImageUrls } from "#services/sales_invoices/line_images";
import { revealLinkToken, salesInvoiceLinkUrl } from "#services/sales_invoices/links";
import { paymentStates } from "#services/sales_invoices/payment_state";
import { consumePdfBudget, type PdfAudience } from "#services/sales_invoices/pdf_limits";
import { versionEvent } from "#services/sales_invoices/versions";

/**
 * A sales invoice as a PDF (`docs/invoices.md` §8): the stored document, its images from the shop's
 * media and the QR code of its link, printed by the PDF service. Made per request and never stored.
 */

/** The content to print: the stored document, or the snapshot of an earlier version. */
async function printedContent(invoice: SalesInvoice, version: number | undefined) {
    const id = Number(invoice.id);
    if (version === undefined || (version === invoice.version && invoice.status !== "draft")) {
        const lines = await salesInvoiceLines(id);
        return { snapshot: contentSnapshot(storedContent(invoice, lines), storedComputation(invoice, lines)) };
    }
    const event = await versionEvent(id, version);
    const snapshot = (event?.payload as { snapshot?: ContentSnapshot } | undefined)?.snapshot;
    if (!event || !snapshot) throw salesInvoiceError("E_SALES_INVOICE_NOT_FOUND", { version });
    return { snapshot, superseded: { version, recordedAt: event.occurredAt.toJSDate() } };
}

export interface SalesInvoicePdf {
    /** `proforma-1024.pdf`, `invoice-1007.pdf`; a draft invoice has no number yet. */
    filename: string;
    body: Buffer;
}

/**
 * Prints a document in `template` (else the shop's default). `version` prints what the customer saw at
 * an earlier version. Throws 503
 * `E_PDF_UNAVAILABLE` when the PDF service is off, busy or down, and 429 when the shop has used up the
 * hourly budget of this `audience`.
 */
export async function salesInvoicePdf(
    invoice: SalesInvoice,
    options: {
        audience: PdfAudience;
        requestId: string;
        version?: number;
        template?: SalesInvoicePdfTemplate;
        /** The caller already took this render from the budget (a batch pays once, up front). */
        budgetTaken?: boolean;
    },
): Promise<SalesInvoicePdf> {
    const { snapshot, superseded } = await printedContent(invoice, options.version);
    /** Before the images are read, so an outage answers at once. */
    if (!pdfRenderer().available()) throw salesInvoiceError("E_PDF_UNAVAILABLE");
    if (!options.budgetTaken) await consumePdfBudget(options.audience);

    const id = Number(invoice.id);
    const payment = (await paymentStates([invoice])).get(id)!;
    const state = displayState(
        { status: invoice.status, expiresAt: invoice.expiresAt?.toJSDate() ?? null },
        new Date(),
        payment.paying,
        payment.settled,
    );
    const settings = await readSalesInvoiceSettings();
    const seller = invoice.seller ?? settings.seller;
    const template = options.template ?? settings.pdfTemplate;
    const token = invoice.status === "draft" || superseded ? null : revealLinkToken(invoice.tokenCiphertext);
    const { shopName, files, assets } = await shopDocumentAssets({
        seller,
        photoUrls: template === "modern" ? await lineImageUrls(snapshot.lines) : [],
        qr: (origin) =>
            token === null ? null : { name: "qr.svg", content: qrSvg(salesInvoiceLinkUrl(origin, token)), mime: "image/svg+xml" },
    });

    const view = salesInvoiceDocumentView({
        invoice,
        snapshot,
        state,
        seller,
        shopName,
        region: await addressRegionName(snapshot.address, "fa"),
        superseded,
    });
    const index = renderSalesInvoiceHtml(view, assets, template);
    try {
        const body = await pdfRenderer().render({ index, files }, { traceId: options.requestId });
        return { filename: `${view.kind}-${view.number ?? "draft"}.pdf`, body };
    } catch (error) {
        if (!(error instanceof PdfRenderError)) throw error;
        logger.error({ err: error, result: error.result, invoice_id: id }, "sales invoice PDF failed");
        throw salesInvoiceError("E_PDF_UNAVAILABLE");
    }
}
