import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { SupportList } from "#/views/support/list/support-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("support");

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
