import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { NewInvoice } from "#/views/sales-invoices/editor/new-invoice";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("invoiceNew");

/** «فاکتور جدید» (`docs/invoices.md` §6.3); `?customer=<id>` prefills the buyer. */
export default async function NewSalesInvoicePage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "sales_invoices.manage");
    return (
        <ClientMessages namespaces={["SalesInvoices", "PdfExport", "ProductPicker", "Orders.new.address", "Orders.new.customer"]}>
            <NewInvoice />
        </ClientMessages>
    );
}
