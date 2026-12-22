import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { LeadsView } from "#/views/leads";

export const generateMetadata = tabMetadata("leads");

export default async function LeadsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Billing", "Leads"]}>
            <LeadsView />
        </ClientMessages>
    );
}
