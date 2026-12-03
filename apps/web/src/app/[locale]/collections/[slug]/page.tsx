import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { CatalogView } from "#/components/catalog/catalog-view";
import { readCatalogParams } from "#/lib/catalog-query";
import { getCollection } from "#/lib/data";
import { routes } from "#/lib/routes";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await params;
    const collection = await getCollection(decodeURIComponent(slug));
    if (!collection) return {};
    return { title: collection.title, description: collection.description?.slice(0, 160) || undefined };
}

/**
 * `/collections/<slug>` (default template): a public collection as a plain catalog listing — the
 * products in the collection's order, with the usual filters and sort. Missing or private → 404.
 */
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
    return (
        <CatalogView
            pathname={routes.collection.generate({ slug: collection.slug })}
            params={catalog}
            fixedCollection={collection.slug}
            title={collection.title}
            subtitle={collection.description ?? undefined}
        />
    );
}
