import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { ProductsImportHistoryScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("importHistory");

export default async function ImportHistoryPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <ProductsImportHistoryScreen />;
}
