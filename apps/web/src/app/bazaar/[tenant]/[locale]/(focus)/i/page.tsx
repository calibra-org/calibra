import type { Metadata } from "next";

import { loadSalesInvoiceMetadata, type SalesInvoiceSearch } from "#/lib/page-models/sales-invoice";
import { SalesInvoiceView } from "#/templates/bazaar/views/sales-invoice";

export function generateMetadata(): Promise<Metadata> {
    return loadSalesInvoiceMetadata();
}

/**
 * `/i/<token>` (bazaar): a sales invoice to check and pay. The proxy renders this fixed route with the
 * token in `?t=` (`lib/sales-invoice/request.ts`), so the shell is one per shop and never holds a token.
 */
export default function SalesInvoicePage({ searchParams }: { searchParams: SalesInvoiceSearch }) {
    return <SalesInvoiceView searchParams={searchParams} />;
}
