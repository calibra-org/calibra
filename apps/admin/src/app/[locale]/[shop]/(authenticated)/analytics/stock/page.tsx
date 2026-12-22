import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { StockView } from "#/views/analytics/stock/stock-view";

interface PageProps {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ status?: string | string[] }>;
}

export const generateMetadata = tabMetadata("analyticsStock");

/** `?status=lowstock` opens the report on that filter (the dashboard's «بررسی موجودی» link). */
export default async function AnalyticsStockPage({ params, searchParams }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const { status } = await searchParams;
    return <StockView initialStatus={typeof status === "string" ? status : undefined} />;
}
