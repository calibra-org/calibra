import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { MessagesScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("messages");

/** Sent-messages log (SMS + email deliveries), inside the store-configuration shell. */
export default async function MessagesPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <MessagesScreen />;
}
