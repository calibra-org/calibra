import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { CollectionsView } from "#/views/marketing/collections/collections-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Marketing.collections" });
    return { title: t("title") };
}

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
