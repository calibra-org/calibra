import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { ProductsView } from "#/views/analytics/products/products-view";

export const generateMetadata = tabMetadata("analyticsProducts");

export default async function AnalyticsProductsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <ProductsView />;
}
