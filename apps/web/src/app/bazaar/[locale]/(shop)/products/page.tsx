import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import { readCatalogParams } from "#/lib/catalog-query";
import { loadListing } from "#/lib/page-models/catalog";
import { listingDesign, withDefaultSort } from "#/templates/bazaar/catalog/design-settings";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { ProductsView } from "#/templates/bazaar/views/listing";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("bazaar.catalog");
    return { title: t("title") };
}

/**
 * `/products` (bazaar): every product, with filters, sort and infinite scroll; the listing page's
 * default sort (when the URL has none) and card style come from the shop's Composer design.
 */
export default async function ProductsPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const [{ locale }, raw] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const catalog = readCatalogParams(raw);
    const { defaultSort, cardStyle } = listingDesign(await resolveDesign("bazaar"));
    const [model, shell] = await Promise.all([loadListing(withDefaultSort(catalog, defaultSort)), getBazaarShell()]);
    return <ProductsView params={catalog} model={model} tree={shell.tree} defaultSort={defaultSort} cardStyle={cardStyle} />;
}
