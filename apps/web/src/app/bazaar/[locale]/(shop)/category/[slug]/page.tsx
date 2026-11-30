import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { LocaleAlternate } from "#/components/layout/locale-alternate";
import { readCatalogParams } from "#/lib/catalog-query";
import { redirect } from "#/lib/i18n/navigation";
import { loadCategoryLanding, loadListing } from "#/lib/page-models/catalog";
import { categoryPath, loadCategory } from "#/lib/page-models/category";
import { htmlToText } from "#/lib/sanitize-html";
import { withCategoryIconNodes } from "#/templates/bazaar/lib/category-icon-nodes";
import {
    type CategoryNode,
    categoryHref,
    categoryIcon,
    categoryImage,
    type FlatCategory,
} from "#/templates/bazaar/lib/category-tree";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { CategoryLandingView, CategoryListingView, type CategoryViewData } from "#/templates/bazaar/views/category";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await params;
    const model = await loadCategory(slug);
    if (!model) return {};
    return {
        title: model.category.name ?? undefined,
        description: htmlToText(model.category.description).slice(0, 160) || undefined,
    };
}

/**
 * `/category/[slug]` (bazaar): a category with sub-categories and a clean URL gets the landing page
 * (tiles, deals, price shortcuts, ranked best sellers, rails); a leaf category, or any URL with
 * filters/sort/page, gets the listing scoped to it. Slug-or-id resolution and the locale-neutral
 * alternate path match the default template.
 */
export default async function CategoryPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string; slug: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const [{ locale, slug }, raw] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const [model, shell] = await Promise.all([loadCategory(slug), getBazaarShell()]);
    if (!model) notFound();
    const { category, trail, children, descendants } = model;
    if (category.slug && decodeURIComponent(slug) !== category.slug) {
        redirect({ href: categoryPath(category), locale });
    }

    /** `image_url` is served before the schema declares it (gap G2), hence the widened type. */
    const toNode = (c: typeof category & Pick<FlatCategory, "image_url">): CategoryNode => ({
        id: c.id,
        name: (c.name ?? "").trim(),
        href: categoryHref(c),
        image: categoryImage(c),
        icon: categoryIcon(c),
        children: [],
    });
    const [tiles, [node]] = await Promise.all([
        withCategoryIconNodes(descendants.map(toNode)),
        withCategoryIconNodes([{ ...toNode(category), children: children.map(toNode) }]),
    ]);
    const data: CategoryViewData = {
        node: node!,
        tiles,
        crumbs: trail.map((c, index) =>
            index === trail.length - 1 ? { label: c.name ?? "" } : { label: c.name ?? "", href: categoryHref(c) },
        ),
        pathname: categoryPath(category),
        id: category.id,
        roots: shell.tree,
    };
    const catalog = readCatalogParams(raw);
    const landing = children.length > 0 && Object.keys(catalog).length === 0;

    return (
        <>
            <LocaleAlternate path={`/category/${category.id}`} />
            {landing ? (
                <CategoryLandingView
                    data={data}
                    landing={await loadCategoryLanding(
                        category.id,
                        data.tiles.filter((tile) => !tile.image),
                    )}
                />
            ) : (
                <CategoryListingView
                    data={data}
                    params={catalog}
                    model={await loadListing(catalog, { category: String(category.id) })}
                />
            )}
        </>
    );
}
