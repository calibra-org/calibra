import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { PageSettings } from "#/views/pages/detail/page-settings";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Pages.settings" });
    return { title: t("metaTitle") };
}

/**
 * One page's settings. The client view loads the page (an id that is not a positive integer shows
 * the not-found state without a request).
 */
export default async function PageSettingsPage({ params }: PageProps) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Pages"]}>
            <PageSettings id={/^[1-9]\d{0,17}$/.test(id) ? Number(id) : 0} />
        </ClientMessages>
    );
}
