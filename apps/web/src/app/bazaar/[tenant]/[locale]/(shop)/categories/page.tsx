import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { CategoriesView } from "#/templates/bazaar/views/categories";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("bazaar.shell");
    return { title: t("categories") };
}

/**
 * `/categories` (bazaar): the category hub (bottom-nav "categories"), server-rendered from the shell's
 * tree. Each category shows its uploaded image, else its `CategoryIcon` (the merchant's pick or a
 * name-based default) — never an auto-picked product photo.
 */
export default async function CategoriesPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const { tree } = await getBazaarShell();
    return <CategoriesView tree={tree} />;
}
