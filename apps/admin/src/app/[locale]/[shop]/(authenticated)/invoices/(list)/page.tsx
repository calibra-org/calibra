import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { tabMetadata } from "#/lib/tab/metadata";

import { InvoicesScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("invoices");

/** «فاکتورها»: sales invoices and proformas (`docs/invoices.md` §6.2). */
export default async function SalesInvoicesPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "sales_invoices.manage");
    return <InvoicesScreen />;
}
