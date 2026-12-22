import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { OverviewView } from "#/views/analytics/overview/overview-view";

export const generateMetadata = tabMetadata("analytics");

export default async function AnalyticsOverviewPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <OverviewView />;
}
