import type { SectionInstance, Slide } from "@raayti/composer";
import { BadgePercent, ThumbsUp } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { SectionLoading } from "#/composer/runtime/render-zone";
import type { CardProduct } from "#/lib/client/card-product";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";

import { CategorySpotlight } from "../../home/category-spotlight";
import { HeroPlaceholder } from "../../home/hero";
import type { HomeCategories, HomeRails, HomeTop } from "../../home/load-home";
import { OfferCards } from "../../home/offer-cards";
import { RailCardsSkeleton } from "../../home/rail-cards-skeleton";
import { RECS_NOTE_SPACE } from "../../home/recs-note-space";
import {
    BestSellersSkeleton,
    BrandRowSkeleton,
    CategoryTiles,
    PromoBanners,
    PromoBannersSkeleton,
    PromoStrip,
    TrustStrip,
    TrustStripSkeleton,
} from "../../home/sections";
import { type CardShape, cardShapes, PLAIN_CARDS } from "../../home/shapes";
import {
    brandRow,
    buildPromoBanners,
    findCategoryNode,
    offerGridCount,
    planCategorySections,
    type PromoBanner,
    settingCount,
    settingRef,
    stripStyle,
    toneClasses,
    trendingOrBest,
} from "../../lib/home";
import { personalIsland } from "../../lib/personal";
import { onlyLiveDeals } from "../../lib/product";
import { DEALS_BAND, DEALS_ROW, DEALS_START, DEALS_TITLE, RAIL_SECTION, RAIL_SECTION_BOXED } from "../../product/card-frame";
import { CountdownSkeleton } from "../../product/skeletons";
import { ButtonLink } from "../../ui/button";
import { SkeletonText } from "../../ui/feedback";
import { ChevronForward, SectionHeader } from "../../ui/layout";
import { slidesToBanners } from "../banners/sections";

import { type HomeContext, type HomeShell, SPOTLIGHT_SIZE } from "./context";
import {
    bestSellersTitle,
    brandsTitle,
    dealsTitle,
    featuredHeading,
    forYouHeading,
    newestHeading,
    offerHeading,
    own,
    type RailHeading,
    topRatedHeading,
} from "./headings";
import {
    type BestSellersData,
    type CategoryRailData,
    type CollectionRailData,
    type ForYouData,
    pickedCategory,
    ratedProducts,
} from "./sections";

/**
 * How each home section looks while its data is on the way (`SectionLoading`), one entry per type of
 * section that loads something. A placeholder is the section itself with everything that is already
 * known (its heading, links, tone, category names, counts) around empty photos, on the same frame
 * constants as the real one, so the products land in place and nothing around them moves.
 *
 * Each `shape` is the least that decides the section's height: it is cached per shop
 * (`home-shapes.ts`), so the placeholder of a shop with "72% sold" meters is taller by exactly that
 * row, and a section that will show nothing reserves nothing.
 */

type Settings = Record<string, unknown>;
type Loading<Data, Shape> = SectionLoading<HomeShell, Data, Shape>;

/** One entry of the map: the loader's data and the shape are the entry's own business. */
const entry = <Data, Shape>(loading: Loading<Data, Shape>) => loading as unknown as SectionLoading<HomeShell>;

/** The page's one "loading" text for screen readers, out of flow beside the first placeholder. */
function Announce({ on }: { on: boolean }) {
    const t = useTranslations("bazaar.common");
    if (!on) return null;
    return (
        <output aria-busy="true" className="sr-only">
            {t("loading")}
        </output>
    );
}

/** Wraps a placeholder with {@link Announce}. */
const announced =
    <Shape,>(Placeholder: (props: PlaceholderProps<Shape>) => ReactNode) =>
    ({ announce, ...props }: PlaceholderProps<Shape> & { announce: boolean }) => (
        <>
            <Announce on={announce} />
            <Placeholder {...props} />
        </>
    );

interface PlaceholderProps<Shape> {
    shape: Shape | undefined;
    settings: Settings;
    context: HomeContext;
    zone: SectionInstance[];
}

/** A product rail (`ProductRail`) with its real heading over card placeholders. */
function RailLoading({
    heading,
    cards,
    boxed = false,
    note = false,
}: {
    heading: Omit<RailHeading, "title"> & { title: ReactNode };
    cards: readonly CardShape[];
    boxed?: boolean;
    /** Keep the personal rails' note line (`RecsNote`). */
    note?: boolean;
}) {
    return (
        <div className={cn(RAIL_SECTION, boxed && RAIL_SECTION_BOXED)}>
            <SectionHeader title={heading.title} icon={heading.icon} href={heading.href} />
            {note ? <span className={RECS_NOTE_SPACE.plain} /> : null}
            <RailCardsSkeleton cards={cards} />
        </div>
    );
}

/** A heading nobody knows yet. */
const PENDING_TITLE = <SkeletonText widths={["w-36"]} />;

/** The shape of a plain product list: its cards, or nothing to show. */
const railShape = (products: readonly CardProduct[]) => (products.length > 0 ? cardShapes(products) : null);

/**
 * Whether a banner section shows its own slides: they are in the design, so it waits for nothing. The
 * editor's canvas always loads (a draft's slides are filtered by its own clock).
 */
function hasOwnBanners(settings: Settings, context: HomeContext): boolean {
    if (context.edit) return false;
    const slides = ((settings.slides as Slide[] | undefined) ?? []).filter((slide) => slide.active !== false);
    return slidesToBanners(slides, context.refs, context.locale).length > 0;
}

/** A section that falls back to generated banners waits only when it has none of its own and may generate. */
const waitsForFallback = (settings: Settings, context: HomeContext) =>
    settings.fallback !== "none" && !hasOwnBanners(settings, context);

const hero = entry<HomeTop, { productCount: number | null }>({
    waits: waitsForFallback,
    shape: ({ data }) => ({ productCount: data.productCount }),
    Skeleton: announced(({ shape, context }) => (
        <HeroPlaceholder brand={context.shell.brand} productCount={shape?.productCount} />
    )),
});

/** The banners without their photos: the colours, words and links are there at once. */
const bannerPair = entry<HomeCategories, { banners: PromoBanner[] }>({
    waits: waitsForFallback,
    shape: ({ data, ordinal }) => {
        const banners = buildPromoBanners(data.lists).slice(ordinal * 2, ordinal * 2 + 2);
        return banners.length > 0 ? { banners: banners.map((banner) => ({ ...banner, images: [] })) } : null;
    },
    Skeleton: announced(({ shape }) => (shape ? <PromoBanners banners={shape.banners} /> : <PromoBannersSkeleton />)),
});

const promoStrip = entry<HomeTop, { dealCount: number | null }>({
    shape: ({ data }) => (data.dealCount === 0 ? null : { dealCount: data.dealCount }),
    Skeleton: announced(({ shape, settings }) => <PromoStrip dealCount={shape?.dealCount} look={stripStyle(settings.style)} />),
});

function DealsLoading({ shape, settings, context }: PlaceholderProps<DealsShape>) {
    const t = useTranslations("bazaar.home");
    const tCommon = useTranslations("bazaar.common");
    return (
        <div className={DEALS_BAND}>
            <div className={DEALS_ROW}>
                <div className={DEALS_START}>
                    <BadgePercent aria-hidden="true" className="size-9 fill-deal-foreground/20" strokeWidth={1.6} />
                    <h2 className={DEALS_TITLE}>{dealsTitle(t, settings, context)}</h2>
                    {personalIsland(settings, context.shell.recsActive) ? <span className={RECS_NOTE_SPACE.deal} /> : null}
                    {(shape?.countdown ?? settings.countdown !== false) ? (
                        <CountdownSkeleton barClassName="bg-deal-foreground/30" />
                    ) : null}
                    <ButtonLink
                        href={routes.deals.generate()}
                        variant="on-deal"
                        size="sm"
                        iconEnd={<ChevronForward className="size-3.5" />}
                    >
                        {tCommon("seeAll")}
                    </ButtonLink>
                </div>
                <div className="min-w-0 flex-1">
                    <RailCardsSkeleton cards={shape?.cards ?? PLAIN_CARDS} className="gap-1" cardClassName="rounded-tile" />
                </div>
            </div>
        </div>
    );
}

interface DealsShape {
    cards: CardShape[];
    /** The band counts down to a known end. */
    countdown: boolean;
}

const deals = entry<HomeTop, DealsShape>({
    shape: ({ data, settings }) => {
        const products = onlyLiveDeals(data.deals.slice(0, settingCount(settings.count, 16, 4, 16)));
        if (products.length === 0) return null;
        return {
            cards: cardShapes(products, { countdowns: false }),
            countdown: settings.countdown !== false && data.dealsEndAt !== null,
        };
    },
    Skeleton: announced(DealsLoading),
});

/** The offer cards' categories, and whether each card is titled by its offers. */
type OffersShape = { id: number; onSale: boolean }[];

function OffersLoading({ shape, settings, context }: PlaceholderProps<OffersShape>) {
    const t = useTranslations("bazaar.home");
    const { tree } = context.shell;
    const planned = shape ?? tree.slice(0, settingCount(settings.max_grids, 4, 1, 4)).map(({ id }) => ({ id, onSale: null }));
    const cards = planned.flatMap(({ id, onSale }) => {
        const node = findCategoryNode(tree, id);
        if (!node) return [];
        const heading = onSale === null ? { title: "", href: node.href } : offerHeading(t, node, onSale);
        return [{ key: `cat-${id}`, categoryId: id, ...heading, tiles: [] }];
    });
    const personal = personalIsland(settings, context.shell.recsActive);
    const row = <OfferCards cards={cards} label={t("offers.label")} cta={t("offers.cta")} reserveSubtitle={personal} pending />;
    if (cards.length === 0) return null;
    if (!personal) return row;
    return (
        <div className="flex flex-col gap-2">
            <span className={RECS_NOTE_SPACE.plain} />
            {row}
        </div>
    );
}

const offerGrids = entry<HomeCategories, OffersShape>({
    shape: ({ data, settings }) => {
        const { grids } = planCategorySections(data.lists, { grids: settingCount(settings.max_grids, 4, 1, 4) });
        if (grids.length === 0) return null;
        return grids.map(({ node, products }) => ({ id: node.id, onSale: products.some((product) => product.on_sale) }));
    },
    Skeleton: announced(OffersLoading),
});

const categoryTiles = entry<HomeCategories, never>({
    Skeleton: announced(({ settings, context }) => (
        <CategoryTiles
            lists={[]}
            tree={context.shell.tree}
            title={own(settings, "title", context)}
            count={settingCount(settings.count, 8, 4, 16)}
            pending
        />
    )),
});

interface BestSellersShape {
    count: number;
    bySales: boolean;
    trending: boolean;
}

function BestSellersLoading({ shape, settings, context }: PlaceholderProps<BestSellersShape>) {
    const t = useTranslations("bazaar.home");
    const title = shape ? bestSellersTitle(t, settings, context, shape) : own(settings, "title", context);
    return <BestSellersSkeleton title={title ?? undefined} count={shape?.count ?? settingCount(settings.count, 9, 3, 9)} />;
}

const bestSellers = entry<BestSellersData, BestSellersShape>({
    shape: ({ data, settings }) => {
        const best = data.categories.bestSellers;
        const ranked = data.trending ? trendingOrBest(data.trending, best) : { products: best, trending: false };
        if (ranked.products.length < 3) return null;
        return {
            count: Math.min(ranked.products.length, settingCount(settings.count, 9, 3, 9)),
            bySales: data.categories.bestSellersRankedBy === "sales",
            trending: ranked.trending,
        };
    },
    Skeleton: announced(BestSellersLoading),
});

type CategoryRailsShape = { id: number; cards: CardShape[] }[];

/** Without a shape: the categories the offer grids leave over come first, as `planCategorySections` picks them. */
function guessCategoryRails(settings: Settings, context: HomeContext, zone: SectionInstance[]): CategoryRailsShape {
    const { tree } = context.shell;
    const grids = offerGridCount(zone);
    return [...tree.slice(grids), ...tree.slice(0, grids)]
        .slice(0, settingCount(settings.max_rails, 3, 1, 6))
        .map(({ id }) => ({ id, cards: [...PLAIN_CARDS] }));
}

const categoryRails = entry<HomeCategories, CategoryRailsShape>({
    shape: ({ data, settings, zone }) => {
        const { rails } = planCategorySections(data.lists, {
            grids: offerGridCount(zone),
            rails: settingCount(settings.max_rails, 3, 1, 6),
        });
        return rails.length > 0 ? rails.map(({ node, products }) => ({ id: node.id, cards: cardShapes(products) })) : null;
    },
    Skeleton: announced(({ shape, settings, context, zone }) =>
        (shape ?? guessCategoryRails(settings, context, zone)).map(({ id, cards }) => {
            const node = findCategoryNode(context.shell.tree, id);
            return node ? (
                <RailLoading
                    key={id}
                    heading={{ title: node.name, href: node.href }}
                    cards={cards}
                    boxed={settings.card !== "plain"}
                />
            ) : null;
        }),
    ),
});

interface CollectionsShape {
    collections: { title: string; href: string; cards: CardShape[] }[];
    /** The automatic picks' cards; empty when curated collections replace them. */
    featured: CardShape[];
}

function CollectionsLoading({ shape, settings, context }: PlaceholderProps<CollectionsShape>) {
    const t = useTranslations("bazaar.home");
    if (!shape) return <RailLoading heading={{ title: PENDING_TITLE, icon: ThumbsUp }} cards={PLAIN_CARDS} />;
    return (
        <>
            {shape.collections.map(({ title, href, cards }) => (
                <RailLoading key={href} heading={{ title, href, icon: ThumbsUp }} cards={cards} />
            ))}
            {shape.featured.length > 0 ? (
                <RailLoading heading={featuredHeading(t, settings, context)} cards={shape.featured} />
            ) : null}
        </>
    );
}

const homeCollections = entry<HomeRails, CollectionsShape>({
    shape: ({ data }) => {
        const collections = data.collections.filter((rail) => rail.products.length > 0);
        if (collections.length === 0 && data.featured.length === 0) return null;
        return {
            collections: collections.map(({ title, href, products }) => ({ title, href, cards: cardShapes(products) })),
            featured: cardShapes(data.featured),
        };
    },
    Skeleton: announced(CollectionsLoading),
});

function TopRatedLoading({ shape, settings, context }: PlaceholderProps<CardShape[]>) {
    const t = useTranslations("bazaar.home");
    return <RailLoading heading={topRatedHeading(t, settings, context)} cards={shape ?? PLAIN_CARDS} />;
}

const topRated = entry<HomeRails, CardShape[]>({
    shape: ({ data, settings }) => railShape(ratedProducts(data, settings)),
    Skeleton: announced(TopRatedLoading),
});

/** How many brand tiles run off the edge of the widest container. */
const BRANDS_SHOWN = 9;

function BrandsLoading({ shape, settings, context }: PlaceholderProps<{ count: number }>) {
    const t = useTranslations("bazaar.home");
    return <BrandRowSkeleton title={brandsTitle(t, settings, context)} count={shape?.count ?? BRANDS_SHOWN} />;
}

const brands = entry<HomeRails, { count: number }>({
    shape: ({ data, settings }) => {
        const { length } = brandRow(data.brands, settings.logos_only === true);
        return length < 3 ? null : { count: Math.min(length, BRANDS_SHOWN) };
    },
    Skeleton: announced(BrandsLoading),
});

function NewestLoading({ shape, settings, context }: PlaceholderProps<CardShape[]>) {
    const t = useTranslations("bazaar.home");
    return <RailLoading heading={newestHeading(t, settings, context)} cards={shape ?? PLAIN_CARDS} />;
}

const newest = entry<HomeRails, CardShape[]>({
    shape: ({ data, settings }) => railShape(data.newest.slice(0, settingCount(settings.count, 12, 4, 12))),
    Skeleton: announced(NewestLoading),
});

/** The strip is four numbers: with them it is already the real one. */
type TrustShape = Pick<HomeTop, "productCount" | "dealCount"> & { brandCount: number; categoryCount: number };

const trustStrip = entry<{ top: HomeTop; rails: HomeRails; categories: number }, TrustShape>({
    shape: ({ data }) => ({
        productCount: data.top.productCount,
        dealCount: data.top.dealCount,
        brandCount: data.rails.brandCount,
        categoryCount: data.categories,
    }),
    Skeleton: announced(({ shape, settings, context }) => {
        const surface = toneClasses(settings.tone, "muted");
        return shape ? (
            <TrustStrip shop={context.shell.brand.name} surface={surface} {...shape} />
        ) : (
            <TrustStripSkeleton surface={surface} />
        );
    }),
});

const collectionRail = entry<CollectionRailData | null, { title: string; href: string; cards: CardShape[] }>({
    shape: ({ data }) =>
        data && data.products.length > 0 ? { title: data.title, href: data.href, cards: cardShapes(data.products) } : null,
    Skeleton: announced(({ shape, settings, context }) => {
        const id = settingRef(settings.collection);
        const picked = id === null ? undefined : context.refs.collections[String(id)];
        if (!picked) return null;
        return (
            <RailLoading
                heading={{ title: own(settings, "title", context) ?? picked.title, href: shape?.href, icon: ThumbsUp }}
                cards={shape?.cards ?? PLAIN_CARDS}
                boxed={settings.card === "boxed"}
            />
        );
    }),
});

const categoryRail = entry<CategoryRailData | null, { href: string; cards: CardShape[] }>({
    shape: ({ data }) => (data && data.products.length > 0 ? { href: data.href, cards: cardShapes(data.products) } : null),
    Skeleton: announced(({ shape, settings, context }) => {
        const id = settingRef(settings.category);
        const picked = id === null ? null : pickedCategory(context, id);
        if (!picked) return null;
        return (
            <RailLoading
                heading={{ title: own(settings, "title", context) ?? picked.name, href: shape?.href ?? picked.href }}
                cards={shape?.cards ?? PLAIN_CARDS}
                boxed={settings.card !== "plain"}
            />
        );
    }),
});

const categorySpotlight = entry<CardProduct[] | null, CardShape[]>({
    shape: ({ data }) => (data && data.length > 0 ? cardShapes(data.slice(0, SPOTLIGHT_SIZE)) : null),
    Skeleton: announced(({ shape, settings, context }) => {
        const id = settingRef(settings.category);
        const category = id === null ? null : pickedCategory(context, id);
        if (!category) return null;
        return (
            <CategorySpotlight
                category={category}
                title={own(settings, "title", context)}
                products={[]}
                pending={shape ?? PLAIN_CARDS.slice(0, SPOTLIGHT_SIZE)}
                subcategories={settings.subcategories === false ? [] : category.children.slice(0, 10)}
                surface={toneClasses(settings.tone, "accent_soft")}
            />
        );
    }),
});

function ForYouLoading({ shape, settings, context }: PlaceholderProps<{ cards: CardShape[]; bySales: boolean }>) {
    const t = useTranslations("bazaar.home");
    const heading = forYouHeading(t, settings, context, shape?.bySales ?? false);
    const known = shape !== undefined || settings.fallback === "newest" || own(settings, "title", context) !== null;
    return (
        <RailLoading
            heading={known ? heading : { ...heading, title: PENDING_TITLE }}
            cards={shape?.cards ?? PLAIN_CARDS}
            boxed={settings.card === "boxed"}
            note={context.shell.recsActive === true}
        />
    );
}

const forYou = entry<ForYouData, { cards: CardShape[]; bySales: boolean }>({
    shape: ({ data }) =>
        data.products.length > 0 ? { cards: cardShapes(data.products), bySales: data.rankedBy === "sales" } : null,
    Skeleton: announced(ForYouLoading),
});

export const HOME_LOADING: Readonly<Record<string, SectionLoading<HomeShell>>> = {
    "bazaar.hero": hero,
    "bazaar.promo_strip": promoStrip,
    "bazaar.deals_rail": deals,
    "bazaar.offer_grids": offerGrids,
    "bazaar.banner_pair": bannerPair,
    "bazaar.category_tiles": categoryTiles,
    "bazaar.best_sellers": bestSellers,
    "bazaar.category_rails": categoryRails,
    "bazaar.home_collections": homeCollections,
    "bazaar.top_rated": topRated,
    "bazaar.brands": brands,
    "bazaar.newest_rail": newest,
    /** Shoppers wait for nothing: the browser's own hint holds the rail's place (`RecentlyViewedRail`). */
    "bazaar.recently_viewed": { waits: (_, context) => context.edit !== null, Skeleton: () => null },
    "bazaar.trust_strip": trustStrip,
    "bazaar.collection_rail": collectionRail,
    "bazaar.category_rail": categoryRail,
    "bazaar.category_spotlight": categorySpotlight,
    "bazaar.for_you_rail": forYou,
};
