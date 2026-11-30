import { Sparkles, Star, ThumbsUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { Suspense } from "react";

import { BannerCarousel } from "../home/banner-carousel";
import { HeroCarousel } from "../home/hero";
import { CategoryBlocksSkeleton, RailsSkeleton } from "../home/home-skeleton";
import type { HomeCategories, HomeRails, HomeTop } from "../home/load-home";
import { PromoTiles } from "../home/promo-tiles";
import {
    BestSellers,
    BrandRow,
    CategoryTiles,
    OfferGrids,
    PromoBanners,
    PromoStrip,
    Shortcuts,
    TrustStrip,
} from "../home/sections";
import { placementBanners } from "../lib/banners";
import type { CategoryNode } from "../lib/category-tree";
import { buildPromoBanners, planCategorySections, topRated } from "../lib/home";
import { DealsRail, ProductRail } from "../product/product-rail";
import { RecentlyViewedRail } from "../product/recently-viewed-rail";
import type { ShopBrand } from "../shell/brand";
import { Container, Separator } from "../ui/layout";

/** What the home renders: the shell's brand + tree, the awaited top, and two streamed parts. */
export interface HomeData {
    brand: ShopBrand;
    tree: CategoryNode[];
    top: HomeTop;
    /** Resolves inside a `<Suspense>`: per-category products + best sellers. */
    categories: Promise<HomeCategories>;
    /** Resolves inside a `<Suspense>`: featured, newest, brands, recently viewed. */
    rails: Promise<HomeRails>;
    /** The server's clock for this request (countdowns render real time). */
    now: number;
}

/** Every category in the tree (trust strip count). */
function countNodes(nodes: readonly CategoryNode[]): number {
    return nodes.reduce((sum, node) => sum + 1 + countNodes(node.children), 0);
}

/**
 * The bazaar home, mobile first: hero carousel (the merchant's `home_hero` banners, or the
 * generated product hero while the shop has none) → deals promo strip → quick-access shortcuts → the
 * time-limited deals band → the merchant's `home_promo` tiles → per-category offer grids → the upper banner pair (`home_duo_1`, else automatic category-discount banners) → shop by category → the
 * best-seller ranked list → category rails → the lower banner pair (`home_duo_2`, else automatic) → featured picks / top rated → brands →
 * newest → recently viewed → the trust strip. The hero and deals are in the first HTML; the
 * category blocks and lower rails stream in behind skeletons of their final geometry.
 */
export function HomeView({ data }: { data: HomeData }) {
    const t = useTranslations("bazaar.home");
    const { brand, tree, top, now } = data;
    const hero = placementBanners(top.placements, "home_hero");
    const promo = placementBanners(top.placements, "home_promo");
    const pairs = {
        upper: placementBanners(top.placements, "home_duo_1"),
        lower: placementBanners(top.placements, "home_duo_2"),
    };
    return (
        <Container className="flex flex-col gap-5 py-3 lg:gap-8 lg:py-6">
            <h1 className="sr-only">{brand.name}</h1>
            {hero ? (
                <BannerCarousel shop={brand.name} banners={hero.banners} desktop={hero.desktop} mobile={hero.mobile} />
            ) : (
                <HeroCarousel brand={brand} products={top.hero} productCount={top.productCount} />
            )}
            <PromoStrip dealCount={top.dealCount} />
            <Shortcuts />
            <DealsRail title={t("deals")} products={top.deals} endsAt={top.dealsEndAt} href="/deals" now={now} />
            {promo ? (
                <PromoTiles shop={brand.name} banners={promo.banners} desktop={promo.desktop} mobile={promo.mobile} />
            ) : null}
            <Suspense fallback={<CategoryBlocksSkeleton />}>
                <CategoryBlocks data={data.categories} tree={tree} now={now} shop={brand.name} pairs={pairs} />
            </Suspense>
            <Suspense fallback={<RailsSkeleton />}>
                <LowerRails
                    data={data.rails}
                    brand={brand}
                    now={now}
                    productCount={top.productCount}
                    dealCount={top.dealCount}
                    categoryCount={countNodes(tree)}
                />
            </Suspense>
        </Container>
    );
}

/** A merchant banner pair (`home_duo_*` placement), or `null` while the shop has none there. */
type BannerPair = ReturnType<typeof placementBanners>;

/** Two wide pair banners side by side; stacked on phones, where they keep their full width. */
const PAIR_GRID_CLASS = "grid-cols-1 sm:grid-cols-2";

async function CategoryBlocks({
    data,
    tree,
    now,
    shop,
    pairs,
}: {
    data: Promise<HomeCategories>;
    tree: CategoryNode[];
    now: number;
    shop: string;
    pairs: { upper: BannerPair; lower: BannerPair };
}) {
    const { lists, bestSellers } = await data;
    const { grids, rails } = planCategorySections(lists);
    const banners = buildPromoBanners(lists);
    /** The merchant's pair when it has one there, else the automatic category-discount pair. */
    const pair = (merchant: BannerPair, fallback: ReturnType<typeof buildPromoBanners>) =>
        merchant ? (
            <PromoTiles
                shop={shop}
                banners={merchant.banners}
                desktop={merchant.desktop}
                mobile={merchant.mobile}
                gridClass={PAIR_GRID_CLASS}
            />
        ) : (
            <PromoBanners banners={fallback} />
        );
    return (
        <>
            <OfferGrids grids={grids} />
            {pair(pairs.upper, banners.slice(0, 2))}
            <Separator variant="band" className="my-0" />
            <CategoryTiles lists={lists} tree={tree} />
            <Separator variant="band" className="my-0" />
            <BestSellers products={bestSellers} />
            {rails.map(({ node, products }) => (
                <ProductRail key={node.id} title={node.name} href={node.href} products={products} now={now} variant="boxed" />
            ))}
            {pair(pairs.lower, banners.slice(2, 4))}
        </>
    );
}

function LowerRailsContent({
    rails,
    brand,
    now,
    productCount,
    dealCount,
    categoryCount,
}: {
    rails: HomeRails;
    brand: ShopBrand;
    now: number;
    productCount: number | null;
    dealCount: number | null;
    categoryCount: number;
}) {
    const t = useTranslations("bazaar.home");
    const rated = topRated([...rails.featured, ...rails.newest].filter((p, i, all) => all.findIndex((x) => x.id === p.id) === i));
    return (
        <>
            {rails.collections.map((rail) => (
                <ProductRail
                    key={rail.href}
                    title={rail.title}
                    icon={ThumbsUp}
                    href={rail.href}
                    products={rail.products}
                    now={now}
                />
            ))}
            <ProductRail
                title={t("featured", { shop: brand.name })}
                icon={ThumbsUp}
                href="/products?featured=1"
                products={rails.featured}
                now={now}
            />
            <ProductRail title={t("topRated")} icon={Star} products={rated} now={now} />
            <Separator variant="band" className="my-0" />
            <BrandRow shop={brand.name} brands={rails.brands} />
            <Separator variant="band" className="my-0" />
            <ProductRail title={t("newest")} icon={Sparkles} href="/products?sort=newest" products={rails.newest} now={now} />
            <RecentlyViewedRail
                initial={rails.recent}
                title={t("recent")}
                subtitle={t("recentSubtitle")}
                href="/account/recently-viewed"
                now={now}
            />
            <TrustStrip
                shop={brand.name}
                productCount={productCount}
                categoryCount={categoryCount}
                brandCount={rails.brandCount}
                dealCount={dealCount}
            />
        </>
    );
}

async function LowerRails({
    data,
    ...rest
}: {
    data: Promise<HomeRails>;
    brand: ShopBrand;
    now: number;
    productCount: number | null;
    dealCount: number | null;
    categoryCount: number;
}) {
    return <LowerRailsContent rails={await data} {...rest} />;
}
