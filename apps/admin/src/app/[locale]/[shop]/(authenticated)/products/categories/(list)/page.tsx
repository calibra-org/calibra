import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { ProductsCategoriesScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("categories");

/**
 * Thin server shell: resolves the locale for next-intl's static optimization and renders the
 * client workbench. The category list — including product counts via the index `used_count` —
 * is fetched in the browser through the admin proxy, so the page never blocks on the API.
 */
export default async function CategoriesPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <ProductsCategoriesScreen />;
}
