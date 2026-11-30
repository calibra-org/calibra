import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { readCatalogParams } from "#/lib/catalog-query";
import { loadListing } from "#/lib/page-models/catalog";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { DEALS_FIXED, DealsView } from "#/templates/bazaar/views/listing";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("bazaar.catalog");
    return { title: t("dealsTitle") };
}

/** `/deals` (bazaar): the on-sale listing under the deals band. */
export default async function DealsPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const [{ locale }, raw] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const catalog = readCatalogParams(raw);
    const [model, shell] = await Promise.all([loadListing(catalog, DEALS_FIXED), getBazaarShell()]);
    return <DealsView params={catalog} model={model} tree={shell.tree} />;
}
