import { Sparkles, Star, ThumbsUp } from "lucide-react";
import { useTranslations } from "next-intl";

import { CategoryBlocksSkeleton, RailsSkeleton } from "../../home/home-skeleton";
import type { HomeCategories, HomeRails, HomeTop } from "../../home/load-home";
import { BestSellers, BrandRow, CategoryTiles, OfferGrids, PromoStrip, Shortcuts, TrustStrip } from "../../home/sections";
import { planCategorySections, topRated } from "../../lib/home";
import { DealsRail, ProductRail } from "../../product/product-rail";
import { RecentlyViewedRail } from "../../product/recently-viewed-rail";

import { countNodes, type HomeRenderer, homeCategories, homeRails, homeTop } from "./context";

/**
 * The bazaar home's non-banner sections as Composer renderers. Foundation ships them as thin
 * adapters over the hand-written home's components and loaders, so the default composition renders
 * exactly the old home; the home builder grows their settings from here.
 */

function DealsSection({ data, context }: { data: HomeTop; context: { now: number } }) {
    const t = useTranslations("bazaar.home");
    return <DealsRail title={t("deals")} products={data.deals} endsAt={data.dealsEndAt} href="/deals" now={context.now} />;
}

function CollectionsSection({
    data,
    context,
}: {
    data: HomeRails;
    context: { now: number; shell: { brand: { name: string } } };
}) {
    const t = useTranslations("bazaar.home");
    return (
        <>
            {data.collections.map((rail) => (
                <ProductRail
                    key={rail.href}
                    title={rail.title}
                    icon={ThumbsUp}
                    href={rail.href}
                    products={rail.products}
                    now={context.now}
                />
            ))}
            <ProductRail
                title={t("featured", { shop: context.shell.brand.name })}
                icon={ThumbsUp}
                href="/products?featured=1"
                products={data.featured}
                now={context.now}
            />
        </>
    );
}

function TopRatedSection({ data, context }: { data: HomeRails; context: { now: number } }) {
    const t = useTranslations("bazaar.home");
    const rated = topRated([...data.featured, ...data.newest].filter((p, i, all) => all.findIndex((x) => x.id === p.id) === i));
    return <ProductRail title={t("topRated")} icon={Star} products={rated} now={context.now} />;
}

function NewestSection({ data, context }: { data: HomeRails; context: { now: number } }) {
    const t = useTranslations("bazaar.home");
    return (
        <ProductRail title={t("newest")} icon={Sparkles} href="/products?sort=newest" products={data.newest} now={context.now} />
    );
}

function RecentSection({ data, context }: { data: HomeRails; context: { now: number } }) {
    const t = useTranslations("bazaar.home");
    return (
        <RecentlyViewedRail
            initial={data.recent}
            title={t("recent")}
            subtitle={t("recentSubtitle")}
            href="/account/recently-viewed"
            now={context.now}
        />
    );
}

/** Today's per-request group loaders (each fetched once, whichever sections read it). */
const top = { load: () => homeTop() };
const categories = { load: (ctx: Parameters<NonNullable<HomeRenderer["load"]>>[0]) => homeCategories(ctx.shell.tree) };
const rails = { load: () => homeRails() };

export const HOME_RENDERERS: Record<string, HomeRenderer> = {
    "bazaar.promo_strip": {
        ...top,
        Component: ({ data }) => <PromoStrip dealCount={(data as HomeTop).dealCount} />,
    },
    "bazaar.shortcuts": { Component: () => <Shortcuts /> },
    "bazaar.deals_rail": {
        ...top,
        Component: ({ data, context }) => <DealsSection data={data as HomeTop} context={context} />,
    },
    "bazaar.offer_grids": {
        ...categories,
        Skeleton: CategoryBlocksSkeleton,
        Component: ({ data }) => <OfferGrids grids={planCategorySections((data as HomeCategories).lists).grids} />,
    },
    "bazaar.category_tiles": {
        ...categories,
        Component: ({ data, context }) => <CategoryTiles lists={(data as HomeCategories).lists} tree={context.shell.tree} />,
    },
    "bazaar.best_sellers": {
        ...categories,
        Component: ({ data }) => <BestSellers products={(data as HomeCategories).bestSellers} />,
    },
    "bazaar.category_rails": {
        ...categories,
        Component: ({ data, context }) => (
            <>
                {planCategorySections((data as HomeCategories).lists).rails.map(({ node, products }) => (
                    <ProductRail
                        key={node.id}
                        title={node.name}
                        href={node.href}
                        products={products}
                        now={context.now}
                        variant="boxed"
                    />
                ))}
            </>
        ),
    },
    "bazaar.home_collections": {
        ...rails,
        Skeleton: RailsSkeleton,
        Component: ({ data, context }) => <CollectionsSection data={data as HomeRails} context={context} />,
    },
    "bazaar.top_rated": {
        ...rails,
        Component: ({ data, context }) => <TopRatedSection data={data as HomeRails} context={context} />,
    },
    "bazaar.brands": {
        ...rails,
        Component: ({ data, context }) => <BrandRow shop={context.shell.brand.name} brands={(data as HomeRails).brands} />,
    },
    "bazaar.newest_rail": {
        ...rails,
        Component: ({ data, context }) => <NewestSection data={data as HomeRails} context={context} />,
    },
    "bazaar.recently_viewed": {
        ...rails,
        Component: ({ data, context }) => <RecentSection data={data as HomeRails} context={context} />,
    },
    "bazaar.trust_strip": {
        load: async (ctx) => ({ top: await homeTop(), rails: await homeRails(), categories: countNodes(ctx.shell.tree) }),
        Component: ({ data, context }) => {
            const {
                top: above,
                rails: lower,
                categories: categoryCount,
            } = data as { top: HomeTop; rails: HomeRails; categories: number };
            return (
                <TrustStrip
                    shop={context.shell.brand.name}
                    productCount={above.productCount}
                    categoryCount={categoryCount}
                    brandCount={lower.brandCount}
                    dealCount={above.dealCount}
                />
            );
        },
    },
};
