import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { InvoicePrintView } from "#/views/invoice-print";

export const generateMetadata = tabMetadata("invoice");

export default async function InvoicePrintPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return <InvoicePrintView id={id} />;
}
