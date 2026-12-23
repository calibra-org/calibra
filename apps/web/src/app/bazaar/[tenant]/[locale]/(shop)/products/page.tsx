import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import { readCatalogParams } from "#/lib/catalog-query";
import { loadListing } from "#/lib/page-models/catalog";
import { listingDesign, withDefaultSort } from "#/templates/bazaar/catalog/design-settings";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { ProductsView } from "#/templates/bazaar/views/listing";
import { ProductsSkeleton } from "#/templates/bazaar/views/listing-skeletons";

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
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <Suspense fallback={<ProductsSkeleton />}>
            <Products searchParams={searchParams} />
        </Suspense>
    );
}

/** The listing for the URL. */
async function Products({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const raw = await searchParams;
    const catalog = readCatalogParams(raw);
    /**
     * The design's default sort matters only when the URL names none: with a sort in the URL the
     * listing starts at once, beside the design and the shell, instead of after the design.
     */
    const designPromise = resolveDesign("bazaar");
    const shellPromise = getBazaarShell();
    const listingPromise =
        catalog.sort !== undefined
            ? loadListing(catalog)
            : designPromise.then((design) => loadListing(withDefaultSort(catalog, listingDesign(design).defaultSort)));
    const [design, model, shell] = await Promise.all([designPromise, listingPromise, shellPromise]);
    const { defaultSort, cardStyle } = listingDesign(design);
    return <ProductsView params={catalog} model={model} tree={shell.tree} defaultSort={defaultSort} cardStyle={cardStyle} />;
}
