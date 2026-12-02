import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { TenantsListView } from "#/views/tenants-list";

export default async function TenantsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Billing", "Handoff", "Tenants"]}>
            <TenantsListView />
        </ClientMessages>
    );
}
