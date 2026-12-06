import { setRequestLocale } from "next-intl/server";

import { RecommendationsView } from "#/views/analytics/recommendations/recommendations-view";

export default async function AnalyticsRecommendationsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <RecommendationsView />;
}
