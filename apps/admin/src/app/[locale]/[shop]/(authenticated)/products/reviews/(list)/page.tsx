import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { ProductsReviewsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("reviews");

export default async function ReviewsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <ProductsReviewsScreen />;
}
