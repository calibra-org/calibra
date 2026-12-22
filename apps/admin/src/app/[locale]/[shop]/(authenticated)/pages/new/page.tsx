import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { PageCreate } from "#/views/pages/create/page-create";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("pageNew");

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
