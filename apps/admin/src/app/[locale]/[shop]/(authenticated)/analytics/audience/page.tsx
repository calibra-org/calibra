import { setRequestLocale } from "next-intl/server";

import { AudienceView } from "#/views/analytics/audience/audience-view";

export default async function AnalyticsAudiencePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <AudienceView />;
}
