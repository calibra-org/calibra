import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { InvoiceDetail } from "#/views/sales-invoices/detail/invoice-detail";

interface PageProps {
    params: Promise<{ locale: string; shop: string; id: string }>;
}

export const generateMetadata = tabMetadata("invoice");

/** One sales invoice, edited in place whatever its state (`docs/invoices.md` §6.5). */
export default async function SalesInvoicePage({ params }: PageProps) {
    const { locale, shop, id } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "sales_invoices.manage");
    if (!/^[1-9]\d*$/.test(id)) notFound();
    return (
        <ClientMessages namespaces={["SalesInvoices", "PdfExport", "ProductPicker", "Orders.new.address", "Orders.new.customer"]}>
            <InvoiceDetail id={Number(id)} />
        </ClientMessages>
    );
}
