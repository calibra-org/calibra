import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { AccountsView } from "#/views/accounts";

export const generateMetadata = tabMetadata("accounts");

export default async function AccountsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Accounts", "Billing", "Tenants"]}>
            <AccountsView />
        </ClientMessages>
    );
}
