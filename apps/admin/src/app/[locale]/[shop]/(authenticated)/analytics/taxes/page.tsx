import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { TaxesView } from "#/views/analytics/taxes/taxes-view";

export const generateMetadata = tabMetadata("analyticsTaxes");

export default async function AnalyticsTaxesPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <TaxesView />;
}
