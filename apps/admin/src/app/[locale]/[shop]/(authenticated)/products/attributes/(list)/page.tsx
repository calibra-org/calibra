import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { ProductsAttributesScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("attributes");

/**
 * Thin server shell: resolves the locale and renders the client workbench. The attribute list is
 * fetched in the browser through the admin proxy; each row's terms are lazy-loaded on expand, so
 * the page never fans out a per-attribute terms request the way the old SSR repo did.
 */
export default async function AttributesPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <ProductsAttributesScreen />;
}
