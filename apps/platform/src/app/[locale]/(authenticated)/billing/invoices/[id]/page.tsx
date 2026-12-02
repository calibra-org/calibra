import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { InvoiceDetailView } from "#/views/invoice-detail";

export default async function InvoicePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Money", "Payments"]}>
            <InvoiceDetailView id={id} />
        </ClientMessages>
    );
}
