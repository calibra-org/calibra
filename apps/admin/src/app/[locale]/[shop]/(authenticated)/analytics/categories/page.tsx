import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { CategoriesView } from "#/views/analytics/categories/categories-view";

export const generateMetadata = tabMetadata("analyticsCategories");

export default async function AnalyticsCategoriesPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <CategoriesView />;
}
