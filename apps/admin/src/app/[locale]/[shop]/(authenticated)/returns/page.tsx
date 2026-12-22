import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ReturnsList } from "#/views/returns/returns-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("returns");

/** Server shell for the return queue; the list itself is client-side (tabs + table + search). */
export default async function ReturnsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Returns"]}>
            <ReturnsList />
        </ClientMessages>
    );
}
