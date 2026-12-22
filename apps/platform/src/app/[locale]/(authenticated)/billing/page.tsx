import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { BillingView } from "#/views/billing";

export const generateMetadata = tabMetadata("billing");

export default async function BillingPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Billing", "Money", "Payments", "Subscriptions", "Tenants"]}>
            <BillingView />
        </ClientMessages>
    );
}
