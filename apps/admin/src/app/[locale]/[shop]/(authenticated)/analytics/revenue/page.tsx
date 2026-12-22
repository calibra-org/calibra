import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { RevenueView } from "#/views/analytics/revenue/revenue-view";

export const generateMetadata = tabMetadata("analyticsRevenue");

export default async function AnalyticsRevenuePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <RevenueView />;
}
