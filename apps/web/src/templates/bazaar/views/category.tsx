import { Flame, Sparkles, Star } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { CatalogParams } from "#/lib/catalog-query";
import { soonestSaleEnd } from "#/lib/client/countdown";
import { formatNumber } from "#/lib/format";
import type { CategoryLandingModel, ListingModel } from "#/lib/page-models/catalog";

import { PriceTiles, RankedList, SubcategoryTiles } from "../catalog/landing-parts";
import { ListingView } from "../catalog/listing-view";
import type { CategoryNode } from "../lib/category-tree";
import { amountLabel, type PriceBucket, priceBuckets } from "../lib/filter-model";
import { DealsRail, ProductRail } from "../product/product-rail";
import { ButtonLink } from "../ui/button";
import { ChipLink } from "../ui/chip";
import { Breadcrumbs, ChevronForward, type Crumb, Container, Separator } from "../ui/layout";

/** The category being shown, in menu-tree form (name, href, image, children). */
export interface CategoryViewData {
    node: CategoryNode;
    /** Ancestors then the category itself, as breadcrumbs. */
    crumbs: Crumb[];
    /** The category page path (`/category/<slug>`). */
    pathname: string;
    /** The API category id the listing filters on. */
    id: number;
    /** Sub-categories at any depth (breadth first) for the landing's tiles. */
    tiles: CategoryNode[];
    /** The shop's root categories (empty-state suggestions). */
    roots: CategoryNode[];
}

/** The listing URL for a category with a preset (a rail's "see all"); `page=1` forces the listing over the landing. */
export function categoryListingHref(pathname: string, preset: Record<string, string> = {}): string {
    const query = new URLSearchParams(Object.keys(preset).length > 0 ? preset : { page: "1" });
    return `${pathname}?${query.toString()}`;
}

/**
 * A category with sub-categories and no filters in the URL: a landing page. Breadcrumbs, the title
 * with its product count, sub-category tiles, the category's deals band, price shortcut tiles, a
 * ranked best-seller list, newest and featured rails, and a "see all products" call to action.
 * Every rail's "see all" opens the category listing with the matching sort or filter preset. Blocks
 * without data are hidden, never padded.
 */
export function CategoryLandingView({ data, landing }: { data: CategoryViewData; landing: CategoryLandingModel }) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const amount = (value: number) => amountLabel(value, locale, landing.currency);
    const name = data.node.name;
    const dealsEnd = soonestSaleEnd(landing.deals, landing.now);
    const buckets = priceBuckets(landing.price);
    const bucketHref = (bucket: PriceBucket) =>
        categoryListingHref(data.pathname, {
            ...(bucket.min !== null ? { min: String(bucket.min) } : {}),
            ...(bucket.max !== null ? { max: String(bucket.max) } : {}),
        });
    const bucketLabel = (bucket: PriceBucket) => {
        if (bucket.min === null) return t("bucketUnder", { max: amount(bucket.max ?? 0) });
        if (bucket.max === null) return t("bucketOver", { min: amount(bucket.min) });
        return t("bucketBetween", { min: amount(bucket.min), max: amount(bucket.max) });
    };
    const total = formatNumber(landing.total, locale);

    return (
        <Container className="flex flex-col gap-5 py-3 lg:gap-8 lg:py-5">
            <Breadcrumbs items={data.crumbs} />
            <header className="flex items-end justify-between gap-3">
                <div className="flex flex-col gap-1">
                    <h1 className="text-title font-black text-foreground lg:text-headline">{name}</h1>
                    {landing.total > 0 ? (
                        <p className="text-body-sm text-muted-foreground tabular-nums">
                            {t("results", { count: landing.total, formatted: total })}
                        </p>
                    ) : null}
                </div>
                {landing.total > 0 ? (
                    <ButtonLink
                        href={categoryListingHref(data.pathname)}
                        variant="outline"
                        size="sm"
                        iconEnd={<ChevronForward className="size-3.5" />}
                        className="hidden lg:inline-flex"
                    >
                        {t("seeAllProducts", { formatted: total, name })}
                    </ButtonLink>
                ) : null}
            </header>
            <SubcategoryTiles
                title={t("shopByCategory")}
                nodes={data.tiles.map((tile) => ({ ...tile, image: tile.image ?? landing.tileImages[tile.id] ?? null }))}
            />
            <DealsRail
                title={t("dealsIn", { name })}
                products={landing.deals}
                endsAt={dealsEnd}
                href={categoryListingHref(data.pathname, { on_sale: "1" })}
                now={landing.now}
            />
            <PriceTiles title={t("shopByPrice")} buckets={buckets} hrefFor={bucketHref} labelFor={bucketLabel} />
            <Separator variant="band" className="my-0" />
            <RankedList
                title={t("bestSellersIn", { name })}
                icon={Flame}
                products={landing.popular.slice(0, 12)}
                href={categoryListingHref(data.pathname, { sort: "popularity" })}
            />
            <Separator variant="band" className="my-0" />
            <ProductRail
                title={t("newestIn", { name })}
                icon={Sparkles}
                products={landing.newest}
                href={categoryListingHref(data.pathname, { sort: "newest" })}
                now={landing.now}
            />
            <ProductRail
                title={t("featuredIn", { name })}
                icon={Star}
                products={landing.featured}
                href={categoryListingHref(data.pathname, { featured: "1" })}
                now={landing.now}
                variant="boxed"
            />
            {landing.total > 0 ? (
                <ButtonLink
                    href={categoryListingHref(data.pathname)}
                    variant="secondary"
                    size="lg"
                    block
                    iconEnd={<ChevronForward />}
                >
                    {t("seeAllProducts", { formatted: total, name })}
                </ButtonLink>
            ) : null}
        </Container>
    );
}

/**
 * A leaf category, or any category with filters/sort in the URL: the listing scoped to it, with its
 * sub-categories (if any) as chips above the results.
 */
export function CategoryListingView({
    data,
    params,
    model,
}: {
    data: CategoryViewData;
    params: CatalogParams;
    model: ListingModel;
}) {
    const t = useTranslations("bazaar.catalog");
    const children = data.node.children;
    return (
        <ListingView
            kind="category"
            pathname={data.pathname}
            params={params}
            fixed={{ category: String(data.id) }}
            model={model}
            title={data.node.name}
            crumbs={data.crumbs}
            noResultsCategories={children.length > 0 ? children : data.roots}
            above={
                children.length > 0 ? (
                    <nav
                        aria-label={t("subcategories")}
                        data-drag-scroll=""
                        className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none lg:mx-0 lg:flex-wrap lg:px-0"
                    >
                        {children.map((child) => (
                            <ChipLink key={child.id} href={child.href}>
                                {child.name}
                            </ChipLink>
                        ))}
                    </nav>
                ) : null
            }
        />
    );
}
