import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import { readCatalogParams } from "#/lib/catalog-query";
import { cardRail, loadListing } from "#/lib/page-models/catalog";
import { listingDesign } from "#/templates/bazaar/catalog/design-settings";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { SearchLandingView, SearchResultsView } from "#/templates/bazaar/views/search";

export async function generateMetadata({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
    const [t, ts, raw] = await Promise.all([getTranslations("bazaar.catalog"), getTranslations("bazaar.shell"), searchParams]);
    const q = readCatalogParams(raw).q;
    return { title: q ? t("searchMetaTitle", { q }) : ts("search"), robots: { index: false } };
}

/**
 * `/search` (bazaar): with a query, the listing filtered by it (+ matching categories and brands);
 * without one, a starting point (recent searches, top categories, best sellers).
 */
export default async function SearchPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const [{ locale }, raw] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const catalog = readCatalogParams(raw);
    if (!catalog.q) {
        const [shell, popular] = await Promise.all([getBazaarShell(), cardRail({ sort: "popularity", limit: 12 })]);
        // oxlint-disable-next-line react/purity -- a server component renders once per request; countdowns need the server's time to render without a placeholder
        const now = Date.now();
        return <SearchLandingView tree={shell.tree} popular={popular} now={now} />;
    }
    const [model, shell, design] = await Promise.all([loadListing(catalog), getBazaarShell(), resolveDesign("bazaar")]);
    return <SearchResultsView params={catalog} model={model} tree={shell.tree} cardStyle={listingDesign(design).cardStyle} />;
}
