import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { NotificationsList } from "#/views/notifications/notifications-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("notifications");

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
