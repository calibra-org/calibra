import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { firstProductImages } from "#/lib/page-models/catalog";
import type { CategoryNode } from "#/templates/bazaar/lib/category-tree";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { CategoriesView } from "#/templates/bazaar/views/categories";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("bazaar.shell");
    return { title: t("categories") };
}

/**
 * `/categories` (bazaar): the category hub (bottom-nav "categories"). Roots and their groups get a
 * product photo while the API serves no category images.
 */
export default async function CategoriesPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const { tree } = await getBazaarShell();
    const shown = tree.flatMap((root) => [root, ...root.children]);
    const images = await firstProductImages(shown.filter((node) => !node.image).map((node) => node.id));
    const withImage = (node: CategoryNode): CategoryNode => ({
        ...node,
        image: node.image ?? images[node.id] ?? null,
        children: node.children.map(withImage),
    });
    return <CategoriesView tree={tree.map(withImage)} />;
}
