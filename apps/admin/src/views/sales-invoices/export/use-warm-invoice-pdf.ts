import { useCallback } from "react";

import { warmPdf } from "#/components/pdf-export/warm-pdf";
import { type SalesInvoice, salesInvoicePdfUrl, useSalesInvoiceSettings } from "#/lib/queries/sales-invoices";
import { useShopSlug } from "#/lib/shop/shop-context";

/** Changes whenever the document does. */
export function invoicePdfRevision(invoice: SalesInvoice): string {
    return invoice.updated_at ?? String(invoice.version);
}

/** Starts making the PDF the export sheet will open on, from the row or button that opens it. */
export function useWarmInvoicePdf(invoice: SalesInvoice): () => void {
    const shop = useShopSlug();
    const settings = useSalesInvoiceSettings();
    const template = settings.data?.pdf_template;
    return useCallback(() => {
        if (template !== undefined) warmPdf(salesInvoicePdfUrl(invoice.id, shop, template), invoicePdfRevision(invoice));
    }, [invoice, shop, template]);
}
