import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { SupportIncidentsView } from "#/views/support/incidents";

export default async function SupportIncidentsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Support"]}>
            <SupportIncidentsView />
        </ClientMessages>
    );
}
