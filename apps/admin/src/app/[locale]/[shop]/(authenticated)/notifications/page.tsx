import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { NotificationsList } from "#/views/notifications/notifications-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "NotificationsPage" });
    return { title: t("title") };
}

/** Notifications: server shell for the client list (header, tabs, table). Every member has one. */
export default async function NotificationsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["NotificationsPage"]}>
            <NotificationsList />
        </ClientMessages>
    );
}
