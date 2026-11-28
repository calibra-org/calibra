import { setRequestLocale } from "next-intl/server";

import { InvoiceDetailView } from "#/views/invoice-detail";

export default async function InvoicePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return <InvoiceDetailView id={id} />;
}
