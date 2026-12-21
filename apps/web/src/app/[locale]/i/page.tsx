import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { SalesInvoice } from "#/components/sales-invoice/sales-invoice";
import { loadSalesInvoice, loadSalesInvoiceMetadata, type SalesInvoiceSearch } from "#/lib/page-models/sales-invoice";

export function generateMetadata(): Promise<Metadata> {
    return loadSalesInvoiceMetadata();
}

/**
 * `/i/<token>`: a sales invoice to check and pay. The proxy renders this fixed route with the token in
 * `?t=` (`lib/sales-invoice/request.ts`); an unknown link is the shop's 404.
 */
export default async function SalesInvoicePage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: SalesInvoiceSearch;
}) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <SalesInvoice {...await loadSalesInvoice(searchParams)} />;
}
