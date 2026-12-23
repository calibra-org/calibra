import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import { readCatalogParams } from "#/lib/catalog-query";
import { getCollection, type StorefrontCollection } from "#/lib/data";
import { loadListing } from "#/lib/page-models/catalog";
import { listingDesign } from "#/templates/bazaar/catalog/design-settings";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { CollectionView } from "#/templates/bazaar/views/listing";
import { CollectionSkeleton } from "#/templates/bazaar/views/listing-skeletons";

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
    const { locale, slug } = await params;
    setRequestLocale(locale);
    /** Before the boundary: an unknown collection answers a real 404. */
    const collection = await getCollection(decodeURIComponent(slug));
    if (!collection) notFound();
    return (
        <Suspense fallback={<CollectionSkeleton collection={collection} />}>
            <CollectionListing collection={collection} searchParams={searchParams} />
        </Suspense>
    );
}

/** The collection for the URL. */
async function CollectionListing({
    collection,
    searchParams,
}: {
    collection: StorefrontCollection;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const raw = await searchParams;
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
