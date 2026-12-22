import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { PageSettings } from "#/views/pages/detail/page-settings";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export const generateMetadata = tabMetadata("page");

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
