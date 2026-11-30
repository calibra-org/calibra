import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import { readCatalogParams } from "#/lib/catalog-query";
import { getCollection } from "#/lib/data";
import { loadListing } from "#/lib/page-models/catalog";
import { listingDesign } from "#/templates/bazaar/catalog/design-settings";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { CollectionView } from "#/templates/bazaar/views/listing";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await params;
    const collection = await getCollection(decodeURIComponent(slug));
    if (!collection) return {};
    return { title: collection.title, description: collection.description?.slice(0, 160) || undefined };
}

/** `/collections/<slug>` (bazaar): a public collection on the shared listing (filters, sort, infinite grid). */
export default async function CollectionPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string; slug: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const [{ locale, slug }, raw] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const collection = await getCollection(decodeURIComponent(slug));
    if (!collection) notFound();
    const catalog = readCatalogParams(raw);
    delete catalog.collection;
    const [model, shell, design] = await Promise.all([
        loadListing(catalog, { collection: collection.slug }),
        getBazaarShell(),
        resolveDesign("bazaar"),
    ]);
    return (
        <CollectionView
            params={catalog}
            model={model}
            tree={shell.tree}
            collection={collection}
            cardStyle={listingDesign(design).cardStyle}
        />
    );
}
