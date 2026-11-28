import { setRequestLocale } from "next-intl/server";

import { InvoicePrintView } from "#/views/invoice-print";

export default async function InvoicePrintPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return <InvoicePrintView id={id} />;
}
