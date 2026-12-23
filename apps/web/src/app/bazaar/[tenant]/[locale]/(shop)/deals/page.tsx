import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import { readCatalogParams } from "#/lib/catalog-query";
import { getDeals } from "#/lib/data";
import { loadListing } from "#/lib/page-models/catalog";
import { listingDesign } from "#/templates/bazaar/catalog/design-settings";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { DealsView, dealsFixed } from "#/templates/bazaar/views/listing";
import { DealsSkeleton } from "#/templates/bazaar/views/listing-skeletons";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("bazaar.catalog");
    return { title: t("dealsTitle") };
}

/**
 * `/deals` (bazaar): the deals block decides what the page lists — curated live deals, else the
 * on-sale fallback — and feeds the category tabs and the countdown; the listing does the rest.
 */
export default async function DealsPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <Suspense fallback={<DealsSkeleton />}>
            <Deals searchParams={searchParams} />
        </Suspense>
    );
}

/** The offers for the URL. */
async function Deals({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const raw = await searchParams;
    const catalog = readCatalogParams(raw);
    delete catalog.deal;
    /** The shell and the design load while the deals block decides what the listing filters on. */
    const shellPromise = getBazaarShell();
    const designPromise = resolveDesign("bazaar");
    const deals = await getDeals(null, 1);
    const [model, shell, design] = await Promise.all([
        loadListing(catalog, dealsFixed(deals.source)),
        shellPromise,
        designPromise,
    ]);
    return (
        <DealsView params={catalog} model={model} tree={shell.tree} deals={deals} cardStyle={listingDesign(design).cardStyle} />
    );
}
