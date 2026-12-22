import { setRequestLocale } from "next-intl/server";

import { requireSession } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { SupportInboxView } from "#/views/support/inbox";

export const generateMetadata = tabMetadata("tickets");

export default async function SupportInboxPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const session = await requireSession(locale);
    return (
        <ClientMessages namespaces={["Billing", "Support"]}>
            <SupportInboxView selfId={session.userId} role={session.role} />
        </ClientMessages>
    );
}
