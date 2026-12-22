import vine from "@vinejs/vine";

import { ORDER_PDF_DOCUMENTS, ORDER_PDF_MAX_ORDERS } from "#services/orders/documents/order_pdf";
import { SALES_INVOICE_PDF_TEMPLATES } from "#services/sales_invoices/document_html";

/**
 * `GET /admin/orders/pdf`: the orders by id, which document, and the invoice's layout (else the shop's
 * default). The query parser already splits `1,2`, but leaves an encoded comma (`1%2C2`) as one string.
 */
export const orderPdfValidator = vine.compile(
    vine.object({
        ids: vine
            .array(vine.number().withoutDecimals().range([1, Number.MAX_SAFE_INTEGER]))
            .parse((value) => (typeof value === "string" ? value.split(",") : value))
            .minLength(1)
            .maxLength(ORDER_PDF_MAX_ORDERS),
        document: vine.enum(ORDER_PDF_DOCUMENTS),
        template: vine.enum(SALES_INVOICE_PDF_TEMPLATES).optional(),
    }),
);
