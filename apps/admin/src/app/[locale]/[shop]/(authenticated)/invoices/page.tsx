import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { InvoicesList } from "#/views/sales-invoices/list/invoices-list";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "SalesInvoices.list" });
    return { title: t("title") };
}

/** «فاکتورها»: sales invoices and proformas (`docs/invoices.md` §6.2). */
export default async function SalesInvoicesPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "sales_invoices.manage");
    return (
        <ClientMessages namespaces={["SalesInvoices"]}>
            <InvoicesList />
        </ClientMessages>
    );
}
