import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { CollectionsView } from "#/views/marketing/collections/collections-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("collections");

/** Marketing → Collections: server shell that sets the locale and hands over to the client view. */
export default async function CollectionsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Marketing.collections"]}>
            <CollectionsView />
        </ClientMessages>
    );
}
