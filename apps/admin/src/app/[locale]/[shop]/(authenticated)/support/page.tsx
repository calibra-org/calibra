import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { SupportList } from "#/views/support/list/support-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Support.list" });
    return { title: t("title") };
}

/** The shop's support tickets (`docs/support.md` §2 "Tickets list"); the list is client-side. */
export default async function SupportPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Support"]}>
            <SupportList />
        </ClientMessages>
    );
}
