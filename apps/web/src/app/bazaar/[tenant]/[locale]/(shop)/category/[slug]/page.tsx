import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { LocaleAlternate } from "#/components/layout/locale-alternate";
import { draftClock } from "#/composer/runtime/clock";
import { resolveDesign } from "#/composer/runtime/resolve-design";
import { readCatalogParams } from "#/lib/catalog-query";
import { redirect } from "#/lib/i18n/navigation";
import { loadCategoryLanding, loadListing } from "#/lib/page-models/catalog";
import { categoryPath, loadCategory } from "#/lib/page-models/category";
import { routes } from "#/lib/routes";
import { htmlToText } from "#/lib/sanitize-html";
import { listingDesign, withDefaultSort } from "#/templates/bazaar/catalog/design-settings";
import type { ListingContext } from "#/templates/bazaar/composer/listing/context";
import { withCategoryIconNodes } from "#/templates/bazaar/lib/category-icon-nodes";
import { type CategoryNode, categoryHref, categoryIcon, categoryImage } from "#/templates/bazaar/lib/category-tree";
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
 * (the `landing` zone of the shop's Composer design: tiles, deals, price shortcuts, ranked best
 * sellers, rails by default); a leaf category, or any URL with filters/sort/page, gets the listing
 * scoped to it (its `above_grid` zone, default sort and card style). Slug-or-id resolution and the
 * locale-neutral alternate path match the default template.
 */
export default async function CategoryPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string; slug: string }>;
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const { locale, slug } = await params;
    setRequestLocale(locale);
    /**
     * Resolve the category before reading the query string: an unknown slug is then decided in the
     * page's shell, so it answers a real 404 (never a 200 page that streams a not-found) and is never
     * stored as a shared shell.
     */
    const model = await loadCategory(slug);
    if (!model) notFound();
    const { category, trail, children, descendants } = model;
    if (category.slug && decodeURIComponent(slug) !== category.slug) {
        redirect({ href: categoryPath(category), locale });
    }
    const [raw, shell, design] = await Promise.all([searchParams, getBazaarShell(), resolveDesign("bazaar")]);

    const toNode = (c: typeof category): CategoryNode => ({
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
        description: htmlToText(category.description).trim() || null,
    };
    const catalog = readCatalogParams(raw);
    const landing = children.length > 0 && Object.keys(catalog).length === 0;

    /** No clock for shoppers (countdowns tick on the browser's clock); the editor's draft render gets one. */
    const now = draftClock(design.edit);
    const context = (total: number, landingModel: ListingContext["shell"]["landing"]): ListingContext => ({
        page: "listing",
        locale,
        now,
        refs: design.refs,
        edit: design.edit,
        shell: { brand: shell.brand, category: data, landing: landingModel, total, recsActive: shell.recsActive },
    });

    if (landing) {
        const landingModel = await loadCategoryLanding(
            category.id,
            data.tiles.filter((tile) => !tile.image),
        );
        return (
            <>
                <LocaleAlternate path={routes.category.generate({ slug: category.id })} />
                <CategoryLandingView
                    data={data}
                    landing={landingModel}
                    design={design}
                    context={context(landingModel.total, landingModel)}
                />
            </>
        );
    }
    const { defaultSort } = listingDesign(design);
    const listing = await loadListing(withDefaultSort(catalog, defaultSort), { category: String(category.id) });
    return (
        <>
            <LocaleAlternate path={routes.category.generate({ slug: category.id })} />
            <CategoryListingView
                data={data}
                params={catalog}
                model={listing}
                design={design}
                context={context(listing.page.meta.total, null)}
            />
        </>
    );
}
