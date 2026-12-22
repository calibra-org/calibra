import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ImportHistory } from "#/views/products/import/import-history";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("importHistory");

export default async function ImportHistoryPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["ProductsImport.done", "ProductsImport.history"]}>
            <ImportHistory />
        </ClientMessages>
    );
}
