import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getBrands } from "#/lib/data";
import { toBrandTiles } from "#/templates/bazaar/lib/brands";
import { BrandsView } from "#/templates/bazaar/views/brands";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("bazaar.catalog");
    return { title: t("brandsTitle") };
}

/** `/brands` (bazaar): the shop's brand directory. */
export default async function BrandsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const brands = toBrandTiles(await getBrands());
    return <BrandsView brands={brands} />;
}
