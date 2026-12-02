import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { PageCreate } from "#/views/pages/create/page-create";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Pages.create" });
    return { title: t("title") };
}

/** Online store → Pages → New page: starter page, titles and address. */
export default async function NewPagePage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Pages"]}>
            <PageCreate />
        </ClientMessages>
    );
}
