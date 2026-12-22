import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { InvoiceDetail } from "#/views/sales-invoices/detail/invoice-detail";

interface PageProps {
    params: Promise<{ locale: string; shop: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "SalesInvoices.detail" });
    return { title: t("resource") };
}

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
