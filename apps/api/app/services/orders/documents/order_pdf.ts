import logger from "@adonisjs/core/services/logger";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import { salesInvoiceError } from "#exceptions/sales_invoice_error";
import Order from "#models/order";
import SalesInvoice from "#models/sales_invoice";
import { loadVariantTerms } from "#services/admin_order_loader";
import { loadRefundedTotal } from "#services/order_refunded_total";
import { orderInvoiceView } from "#services/orders/documents/order_document_view";
import { renderPackingSlip } from "#services/orders/documents/packing_slip";
import { PdfRenderError } from "#services/pdf/gotenberg_client";
import { pdfRenderer } from "#services/pdf/renderer";
import { shopDocumentAssets } from "#services/sales_invoices/document_assets";
import { renderSalesInvoiceHtml, type SalesInvoicePdfTemplate } from "#services/sales_invoices/document_html";
import { SALES_INVOICE_ORDER_SOURCE } from "#services/sales_invoices/invoice_rules";
import { readSalesInvoiceSettings } from "#services/sales_invoices/invoice_settings";
import { lineImageUrls } from "#services/sales_invoices/line_images";
import { salesInvoicePdf } from "#services/sales_invoices/pdf";
import { consumePdfBudget } from "#services/sales_invoices/pdf_limits";

/** Orders as PDFs (`docs/invoices.md` §8.8): the invoice in the shop's layouts, or the packing slip. */

export const ORDER_PDF_DOCUMENTS = ["invoice", "packing_slip"] as const;
export type OrderPdfDocument = (typeof ORDER_PDF_DOCUMENTS)[number];

/** Orders in one file. The request holds a database connection while it renders, so it stays short. */
export const ORDER_PDF_MAX_ORDERS = 30;

/** Renders of one request at a time, which leaves the queue room for other shops. */
const PARALLEL = 2;

interface OrderPdfOptions {
    document: OrderPdfDocument;
    template?: SalesInvoicePdfTemplate;
    requestId: string;
}

export interface OrderPdf {
    filename: string;
    body: Buffer;
}

/** The orders in the order asked for, with everything the documents print. */
async function printedOrders(ids: readonly number[]): Promise<Order[]> {
    // oxlint-disable-next-line raayti/orders-listed-scope -- prints the orders named by id, as the order page opens them
    const orders = await Order.query()
        .whereIn("id", [...ids])
        .whereNull("deleted_at")
        .preload("lineItems", (lines) => lines.orderBy("id", "asc"))
        .preload("billingAddress", (address) =>
            address.preload("iranExtension").preload("region", (region) => region.preload("translations")),
        )
        .preload("shippingAddress", (address) => address.preload("region", (region) => region.preload("translations")))
        .preload("shippingLines")
        .preload("feeLines")
        .preload("couponLines")
        .preload("customer", (customer) => customer.preload("user").preload("iranProfile"));
    const byId = new Map(orders.map((order) => [Number(order.id), order]));
    return ids.map((id) => {
        const order = byId.get(id);
        if (!order) throw new ResourceNotFoundException("Order not found");
        return order;
    });
}

/** An order paid through a sales invoice prints that document, never a second invoice of its own. */
async function salesInvoiceOf(order: Order): Promise<SalesInvoice | null> {
    if (order.createdVia !== SALES_INVOICE_ORDER_SOURCE) return null;
    return SalesInvoice.query().where("order_id", Number(order.id)).first();
}

/**
 * Reads what one order prints and returns its render. The reads share the request's one connection, so
 * they run in turn; only the renders overlap.
 */
async function prepareOrder(order: Order, options: OrderPdfOptions): Promise<() => Promise<Buffer>> {
    if (options.document === "invoice") {
        const invoice = await salesInvoiceOf(order);
        if (invoice) {
            const { requestId, template } = options;
            const pdf = await salesInvoicePdf(invoice, { audience: "dashboard", requestId, template, budgetTaken: true });
            return () => Promise.resolve(pdf.body);
        }
    }
    await loadVariantTerms(order);
    await loadRefundedTotal(order);
    const { seller, pdfTemplate } = await readSalesInvoiceSettings();
    const template = options.template ?? pdfTemplate;
    const slip = options.document === "packing_slip";
    const rows = order.lineItems.map((line) => ({
        product_id: line.productId === null ? null : Number(line.productId),
        variation_id: line.variationId === null ? null : Number(line.variationId),
    }));
    const { assets, files, shopName } = await shopDocumentAssets({
        seller,
        photoUrls: slip || template === "modern" ? await lineImageUrls(rows) : [],
    });
    const index = slip
        ? renderPackingSlip(order, seller, shopName, assets)
        : renderSalesInvoiceHtml(orderInvoiceView(order, seller, shopName), assets, template);
    return () => pdfRenderer().render({ index, files }, { traceId: options.requestId });
}

/**
 * One PDF of `document` for the orders, in the order given. Throws 404 when one of them is not here, 503
 * `E_PDF_UNAVAILABLE` when the PDF service is off, busy or down, and 429 past the shop's hourly budget.
 */
export async function orderPdf(ids: readonly number[], options: OrderPdfOptions): Promise<OrderPdf> {
    const orders = await printedOrders(ids);
    if (!pdfRenderer().available()) throw salesInvoiceError("E_PDF_UNAVAILABLE");
    await consumePdfBudget("dashboard", orders.length);
    try {
        const pages: Buffer[] = [];
        for (let start = 0; start < orders.length; start += PARALLEL) {
            const renders: (() => Promise<Buffer>)[] = [];
            for (const order of orders.slice(start, start + PARALLEL)) renders.push(await prepareOrder(order, options));
            pages.push(...(await Promise.all(renders.map((render) => render()))));
        }
        const body = pages.length === 1 ? pages[0]! : await pdfRenderer().merge(pages, { traceId: options.requestId });
        const kind = options.document === "invoice" ? "invoice" : "packing-slip";
        const filename = orders.length === 1 ? `order-${orders[0]!.orderNumber}-${kind}.pdf` : `orders-${kind}s.pdf`;
        return { filename, body };
    } catch (error) {
        if (!(error instanceof PdfRenderError)) throw error;
        logger.error({ err: error, result: error.result, order_ids: ids }, "order PDF failed");
        throw salesInvoiceError("E_PDF_UNAVAILABLE");
    }
}
