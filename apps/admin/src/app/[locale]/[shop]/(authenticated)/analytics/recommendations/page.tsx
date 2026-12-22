import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { RecommendationsView } from "#/views/analytics/recommendations/recommendations-view";

export const generateMetadata = tabMetadata("analyticsRecommendations");

export default async function AnalyticsRecommendationsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <RecommendationsView />;
}
