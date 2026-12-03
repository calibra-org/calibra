import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CatalogView } from "#/components/catalog/catalog-view";
import { SearchBox } from "#/components/layout/search-box";
import { readCatalogParams } from "#/lib/catalog-query";
import { routes } from "#/lib/routes";

export async function generateMetadata({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
    const [t, raw] = await Promise.all([getTranslations("search"), searchParams]);
    const q = readCatalogParams(raw).q;
    return { title: q ? t("resultsFor", { query: q }) : t("label"), robots: { index: false } };
}

/**
 * Search results — the catalog filtered by `search`. With no query yet (the mobile tab bar's search
 * tab) it shows a focused search field first.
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
    const t = await getTranslations("search");
    const catalog = readCatalogParams(raw);
    return (
        <div className="space-y-6">
            <SearchBox className="md:hidden" autoFocus={!catalog.q} />
            {catalog.q ? (
                <CatalogView pathname={routes.search.generate()} params={catalog} title={t("resultsFor", { query: catalog.q })} />
            ) : null}
        </div>
    );
}
