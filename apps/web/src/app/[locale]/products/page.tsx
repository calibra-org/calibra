import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CatalogView } from "#/components/catalog/catalog-view";
import { readCatalogParams } from "#/lib/catalog-query";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("catalog");
    return { title: t("title") };
}

/** All products, with filters, sort, and pagination. */
export default async function ProductsPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const [{ locale }, raw] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const t = await getTranslations("catalog");
    return <CatalogView pathname="/products" params={readCatalogParams(raw)} title={t("title")} />;
}
