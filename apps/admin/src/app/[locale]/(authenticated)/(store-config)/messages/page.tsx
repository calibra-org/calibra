import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { MessagesLog } from "#/views/messages/messages-log";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Messages" });
    return { title: t("title") };
}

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
