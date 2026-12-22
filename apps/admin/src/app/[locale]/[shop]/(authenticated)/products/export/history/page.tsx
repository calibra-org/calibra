import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ExportHistory } from "#/views/products/export/export-history";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("exportHistory");

export default async function ExportHistoryPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["ProductsExport.done", "ProductsExport.history"]}>
            <ExportHistory />
        </ClientMessages>
    );
}
