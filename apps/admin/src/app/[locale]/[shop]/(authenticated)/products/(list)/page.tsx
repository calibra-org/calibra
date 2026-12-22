import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { ProductsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("products");

/**
 * Products list page. The page itself is a server component (so next-intl's static optimization
 * still kicks in); the interactive list, including TanStack Query hooks and TanStack Table
 * state, lives inside `ProductsList` as a client component.
 */
export default async function ProductsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <ProductsScreen />;
}
