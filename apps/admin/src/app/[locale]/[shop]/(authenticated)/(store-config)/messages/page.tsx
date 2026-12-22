import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { MessagesLog } from "#/views/messages/messages-log";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("messages");

/** Sent-messages log (SMS + email deliveries), inside the store-configuration shell. */
export default async function MessagesPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Messages"]}>
            <MessagesLog />
        </ClientMessages>
    );
}
