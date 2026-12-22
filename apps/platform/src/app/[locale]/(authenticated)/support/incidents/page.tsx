import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { SupportIncidentsView } from "#/views/support/incidents";

export const generateMetadata = tabMetadata("incidents");

export default async function SupportIncidentsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Support"]}>
            <SupportIncidentsView />
        </ClientMessages>
    );
}
