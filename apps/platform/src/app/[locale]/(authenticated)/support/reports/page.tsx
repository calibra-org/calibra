import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { SupportReportsView } from "#/views/support/reports";

export const generateMetadata = tabMetadata("reports");

export default async function SupportReportsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Support"]}>
            <SupportReportsView />
        </ClientMessages>
    );
}
