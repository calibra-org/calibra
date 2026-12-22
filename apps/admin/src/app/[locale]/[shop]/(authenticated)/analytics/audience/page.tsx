import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { AudienceView } from "#/views/analytics/audience/audience-view";

export const generateMetadata = tabMetadata("analyticsAudience");

export default async function AnalyticsAudiencePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <AudienceView />;
}
