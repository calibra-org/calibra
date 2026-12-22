import { setRequestLocale } from "next-intl/server";

import { requireSession } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { SupportSettingsView } from "#/views/support/settings";

export const generateMetadata = tabMetadata("supportSettings");

export default async function SupportSettingsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const session = await requireSession(locale);
    return (
        <ClientMessages namespaces={["Sortable", "Support"]}>
            <SupportSettingsView canEdit={session.role === "owner"} />
        </ClientMessages>
    );
}
