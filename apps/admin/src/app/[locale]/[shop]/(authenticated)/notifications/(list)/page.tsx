import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { NotificationsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("notifications");

/** Notifications: server shell for the client list (header, tabs, table). Every member has one. */
export default async function NotificationsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <NotificationsScreen />;
}
