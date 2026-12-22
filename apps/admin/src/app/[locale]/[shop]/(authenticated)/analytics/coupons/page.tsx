import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { CouponsView } from "#/views/analytics/coupons/coupons-view";

export const generateMetadata = tabMetadata("analyticsCoupons");

export default async function AnalyticsCouponsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <CouponsView />;
}
