import type { SalesInvoiceDocumentView } from "#services/sales_invoices/document_view";
import { renderModernInvoice } from "#services/sales_invoices/templates/modern";
import { renderOfficialInvoice } from "#services/sales_invoices/templates/official";

/**
 * The printed sales invoice (`docs/invoices.md` §8.2): one self-contained, right-to-left, Persian HTML
 * document with inline CSS and no scripts, in one of the shop's templates. Pure, so the specs read
 * exactly what the PDF service prints. Shared pieces live in `templates/parts.ts`; every value that
 * came from a person goes through its `escapeHtml`.
 */

/** The printed layouts a member can pick when exporting (§8.7). */
export const SALES_INVOICE_PDF_TEMPLATES = ["modern", "official"] as const;
export type SalesInvoicePdfTemplate = (typeof SALES_INVOICE_PDF_TEMPLATES)[number];

export function isSalesInvoicePdfTemplate(value: unknown): value is SalesInvoicePdfTemplate {
    return typeof value === "string" && (SALES_INVOICE_PDF_TEMPLATES as readonly string[]).includes(value);
}

/** The shop's look, for the template that wears it. Colours are checked CSS colour values. */
export interface SalesInvoiceDocumentBrand {
    accent: string;
    accentInk: string;
    tagline: string | null;
    /** The storefront's host, printed in the modern footer (`volta.raayti.com`). */
    website: string | null;
}

/** Names of the uploaded files the page refers to; `null` leaves the image out. */
export interface SalesInvoiceDocumentAssets {
    logo: string | null;
    stamp: string | null;
    signature: string | null;
    /** The QR code of the link; a draft has no link. */
    qr: string | null;
    /** The product photo of each row, by position; `null` for a row without one. Only «مدرن» prints them. */
    lineImages: readonly (string | null)[];
    /** The body's font files. */
    fontRegular: string;
    fontBold: string;
    brand: SalesInvoiceDocumentBrand;
}

/** The page of one document in `template`. */
export function renderSalesInvoiceHtml(
    view: SalesInvoiceDocumentView,
    assets: SalesInvoiceDocumentAssets,
    template: SalesInvoicePdfTemplate = "modern",
): string {
    return template === "official" ? renderOfficialInvoice(view, assets) : renderModernInvoice(view, assets);
}
