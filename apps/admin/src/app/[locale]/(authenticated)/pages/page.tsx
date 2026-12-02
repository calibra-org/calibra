import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { PagesList } from "#/views/pages/list/pages-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Pages" });
    return { title: t("title") };
}

/** Online store → Pages: server shell for the client list (header, tabs, table). */
export default async function PagesPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Pages"]}>
            <PagesList />
        </ClientMessages>
    );
}
