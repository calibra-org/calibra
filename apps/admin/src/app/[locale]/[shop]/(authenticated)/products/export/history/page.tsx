import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { ProductsExportHistoryScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("exportHistory");

export default async function ExportHistoryPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <ProductsExportHistoryScreen />;
}
