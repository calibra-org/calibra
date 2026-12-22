import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { OverviewView } from "#/views/overview";

export const generateMetadata = tabMetadata("overview");

export default async function OverviewPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Attention", "Overview", "Signup", "Tenants"]}>
            <OverviewView />
        </ClientMessages>
    );
}
