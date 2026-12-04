import type { SectionInstance } from "@raayti/composer";
import { Sparkles, Star, ThumbsUp } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { editable } from "#/composer/runtime/render-zone";
import type { CardProduct } from "#/lib/client/card-product";
import { productImageSrc } from "#/lib/product-image";
import { routes } from "#/lib/routes";

import { CategorySpotlight } from "../../home/category-spotlight";
import { CategoryBlocksSkeleton, RailsSkeleton } from "../../home/home-skeleton";
import type { HomeCategories, HomeRails, HomeTop } from "../../home/load-home";
import { OfferCards } from "../../home/offer-cards";
import { PersonalOfferCards } from "../../home/personal-cards";
import { PersonalDeals } from "../../home/personal-deals";
import type { RecsControlsCopy } from "../../home/personal-deals-why";
import { PersonalRail } from "../../home/personal-rail";
import { BestSellers, BrandRow, CategoryTiles, PromoStrip, Shortcuts, TrustStrip } from "../../home/sections";
import { BADGE_ICON_NAMES, ServiceBadges } from "../../home/service-badges";
import { Story } from "../../home/story";
import {
    badgeItems,
    brandRow,
    categoryRailHref,
    categoryRailSort,
    findCategoryNode,
    offerGridCount,
    onSaleFirst,
    planCategorySections,
    rankSetting,
    ratingFloor,
    settingCount,
    settingRef,
    settingText,
    stripStyle,
    toneClasses,
    topRated,
    trendingOrBest,
} from "../../lib/home";
import { forYouWidget, type OfferCardData, pageRecsWidgets, personalIsland } from "../../lib/personal";
import { onlyLiveDeals, productHref, saleDiscount } from "../../lib/product";
import { DealsRail, ProductRail } from "../../product/product-rail";
import { RecentlyViewedRail } from "../../product/recently-viewed-rail";
import { EmptySectionPlaceholder } from "../kit";
import { sectionHref } from "../links";

import {
    categoryProducts,
    collectionProducts,
    countNodes,
    type HomeContext,
    type HomeRenderer,
    homeCategories,
    homeRails,
    homeRecent,
    homeTop,
    sortedProducts,
    spotlightProducts,
} from "./context";

/**
 * The bazaar home's non-banner sections as Composer renderers. Each reads its settings (validated by
 * `@raayti/composer`, defaults = the hand-written home) and renders today's components; the data
 * still comes from the admin-managed sources through the shared per-request loaders. A section with
 * nothing to show renders nothing for shoppers and, in the editor's frame, a placeholder that says
 * why ("pick a collection"), so the merchant can still see and select it. Merchant text is marked
 * editable in place with `editable()`.
 */

type Settings = Record<string, unknown>;

/** Why a section is empty (`composer.sections.kit.empty.<reason>`). */
type EmptyReason =
    | "no_deals"
    | "few_products"
    | "no_categories"
    | "few_brands"
    | "few_rated"
    | "recently_viewed"
    | "pick_collection"
    | "collection_missing"
    | "collection_empty"
    | "pick_category"
    | "category_empty"
    | "story_empty"
    | "badges_empty";

/** Editor frame only: the outline of an empty section with its reason; nothing for shoppers. */
function Empty({ context, section, reason }: { context: HomeContext; section: SectionInstance; reason: EmptyReason }) {
    if (!context.edit) return null;
    return <EmptyNote type={section.type} reason={reason} />;
}

/** Rendered only in edit mode, where the `composer.*` messages are loaded. */
function EmptyNote({ type, reason }: { type: string; reason: EmptyReason }) {
    const t = useTranslations("composer.sections");
    return <EmptySectionPlaceholder label={t(`${type.replace("bazaar.", "")}.label`)} hint={t(`kit.empty.${reason}`)} />;
}

/** The merchant's text of `key` in this locale, or `null` (the template's own copy then). */
const own = (settings: Settings, key: string, context: HomeContext) => settingText(settings[key], context.locale);

/** In-place text marker of a field (edit mode only). */
const mark = (context: HomeContext, section: SectionInstance, field: string) => editable(context, section.id, field);

/** De-duplicated by product id, first occurrence wins. */
const unique = (products: readonly CardProduct[]) =>
    products.filter((product, index, all) => all.findIndex((other) => other.id === product.id) === index);

function PromoStripSection({ data, settings, section, context }: SectionArgs<HomeTop>) {
    if (data.dealCount === 0) return <Empty context={context} section={section} reason="no_deals" />;
    return <PromoStrip dealCount={data.dealCount} look={stripStyle(settings.style)} />;
}

/** How many items the home's recently viewed rail shows (`recentIds`' default). */
const RECENT_RAIL_ITEMS = 12;

/** How many of the newest views the page's recently viewed rail shows (0 without one): personal sections skip them. */
const shownRecent = (zone: readonly SectionInstance[]) =>
    zone.some((entry) => entry.type === "bazaar.recently_viewed") ? RECENT_RAIL_ITEMS : 0;

type HomeT = ReturnType<typeof useTranslations<"bazaar.home">>;

/** The shopper controls' copy every personal section shares (`docs/recommendations.md` §8.2). */
function controlsCopy(t: HomeT, deals = false): RecsControlsCopy {
    return {
        why: t("dealsForYou.why"),
        whyBody: t("dealsForYou.whyBody"),
        ...(deals ? { whyDeals: t("dealsForYou.whyDeals") } : {}),
        close: t("dealsForYou.close"),
        switchLabel: t("recsControls.switch"),
        switchHint: t("recsControls.switchHint"),
        notInterested: t("recsControls.notInterested"),
        hidden: t("recsControls.hidden"),
    };
}

function DealsSection({ data, settings, section, context, zone }: SectionArgs<HomeTop>) {
    const t = useTranslations("bazaar.home");
    const count = settingCount(settings.count, 16, 4, 16);
    const products = data.deals.slice(0, count);
    if (onlyLiveDeals(products).length === 0) return <Empty context={context} section={section} reason="no_deals" />;
    /**
     * Personal mode ("Deals for you", D12): a client island over this same public band, only on a shop
     * where personal recommendations are live (`recsActive`). The editor's canvas draws the island's
     * fallback in the same geometry (reserved line included) without asking for anything, so the
     * merchant previews the height shoppers get; elsewhere the plain band has no reserved line.
     */
    if (personalIsland(settings, context.shell.recsActive)) {
        return (
            <PersonalDeals
                enabled={!context.edit}
                titleAttrs={mark(context, section, "title")}
                products={products}
                count={count}
                endsAt={settings.countdown === false ? null : data.dealsEndAt}
                href={routes.deals.generate()}
                title={own(settings, "title", context) ?? t("deals")}
                copy={{
                    ...controlsCopy(t, true),
                    title: t("dealsForYou.title"),
                    subtitle: t("dealsForYou.subtitle"),
                    priceDrop: t("dealsForYou.priceDrop"),
                }}
                shownRecent={shownRecent(zone)}
                widgets={pageRecsWidgets(zone)}
            />
        );
    }
    return (
        <DealsRail
            title={own(settings, "title", context) ?? t("deals")}
            titleAttrs={mark(context, section, "title")}
            products={products}
            endsAt={settings.countdown === false ? null : data.dealsEndAt}
            href={routes.deals.generate()}
        />
    );
}

function OfferGridsSection({ data, settings, section, context, zone }: SectionArgs<HomeCategories>) {
    const t = useTranslations("bazaar.home");
    const { grids } = planCategorySections(data.lists, { grids: settingCount(settings.max_grids, 4, 1, 4) });
    if (grids.length === 0) return <Empty context={context} section={section} reason="few_products" />;
    /**
     * Personal mode (W5 / W6 / the deals card, D13): a client island over today's cards, drawn in the
     * same geometry, only on a shop where personal recommendations are live. The editor's canvas draws
     * the island's fallback (reserved lines included) without a request; a shop without personal mode
     * draws the plain cards, with no reserved line. One card renderer for all three (`OfferCards`).
     */
    const fallback: OfferCardData[] = grids.map(({ node, products }) => {
        const onSale = products.some((p) => p.on_sale);
        return {
            key: `cat-${node.id}`,
            categoryId: node.id,
            title: t(onSale ? "offers.titleOnSale" : "offers.title", { category: node.name }),
            href: onSale ? routes.products.generate(undefined, { category: node.id, on_sale: "1" }) : node.href,
            tiles: onSaleFirst(products).map((product) => ({
                href: productHref(product),
                image: productImageSrc(product),
                alt: product.name ?? "",
                percent: saleDiscount(product),
            })),
        };
    });
    if (!personalIsland(settings, context.shell.recsActive)) {
        return <OfferCards cards={fallback} label={t("offers.label")} cta={t("offers.cta")} reserveSubtitle={false} />;
    }
    return (
        <PersonalOfferCards
            enabled={!context.edit}
            fallback={fallback}
            widgets={pageRecsWidgets(zone)}
            shownRecent={shownRecent(zone)}
            copy={{
                ...controlsCopy(t, true),
                label: t("offers.label"),
                cta: t("offers.cta"),
                note: t("dealsForYou.subtitle"),
                keepShopping: t.raw("personalCards.keepShopping") as string,
                picks: t.raw("personalCards.picks") as string,
                subtitle: t("personalCards.subtitle"),
                deals: t("personalCards.deals"),
                dealsHref: routes.deals.generate(),
                priceBand: t.raw("personalCards.priceBand") as string,
            }}
        />
    );
}

/** "Related to items you viewed" (W9): the fallback rail's data (best sellers or new arrivals). */
interface ForYouData {
    products: CardProduct[];
    rankedBy: "sales" | "engagement" | null;
}

function ForYouSection({ data, settings, section, context, zone }: SectionArgs<ForYouData>) {
    const t = useTranslations("bazaar.home");
    const newest = settings.fallback === "newest";
    const fallbackTitle = newest ? t("newest") : data.rankedBy === "sales" ? t("bestSellers") : t("mostViewed");
    const title = own(settings, "title", context);
    const variant = settings.card === "boxed" ? "boxed" : "plain";
    const fallbackHref = routes.products.generate(undefined, { sort: newest ? "newest" : "popularity" });
    /**
     * A shop without personal recommendations shows the plain public rail (no island, no reserved line);
     * the editor's canvas draws the island's fallback, reserved line included, without a request.
     */
    if (context.edit && data.products.length === 0) return <Empty context={context} section={section} reason="few_products" />;
    if (context.shell.recsActive !== true) {
        return (
            <ProductRail
                title={title ?? fallbackTitle}
                titleAttrs={mark(context, section, "title")}
                icon={Sparkles}
                href={fallbackHref}
                products={data.products}
                variant={variant}
            />
        );
    }
    return (
        <PersonalRail
            enabled={!context.edit}
            titleAttrs={mark(context, section, "title")}
            fallback={data.products}
            fallbackTitle={title ?? fallbackTitle}
            fallbackHref={fallbackHref}
            variant={variant}
            widgets={pageRecsWidgets(zone)}
            shownRecent={shownRecent(zone)}
            widgetKey={forYouWidget(settings.source)}
            copy={{
                ...controlsCopy(t),
                title: t("forYou.title"),
                because: t.raw("forYou.because") as string,
                subtitle: t("forYou.subtitle"),
                popularIn: t.raw("forYou.popularIn") as string,
                joinTwo: t.raw("forYou.joinTwo") as string,
                picked: t("forYou.picked"),
                pickedSubtitle: t("forYou.pickedSubtitle"),
            }}
        />
    );
}

function CategoryTilesSection({ data, settings, section, context }: SectionArgs<HomeCategories>) {
    if (context.shell.tree.length === 0) return <Empty context={context} section={section} reason="no_categories" />;
    return (
        <CategoryTiles
            lists={data.lists}
            tree={context.shell.tree}
            title={own(settings, "title", context)}
            titleAttrs={mark(context, section, "title")}
            count={settingCount(settings.count, 8, 4, 16)}
        />
    );
}

/** The best-seller section's data: the home's best sellers, plus the trending list when it ranks by trend. */
interface BestSellersData {
    categories: HomeCategories;
    trending: CardProduct[] | null;
}

function BestSellersSection({ data, settings, section, context }: SectionArgs<BestSellersData>) {
    const t = useTranslations("bazaar.home");
    const { categories } = data;
    /**
     * `rank: trending` (W16) shows the fastest-rising items under «پرطرفدارهای این هفته» when enough
     * trend; otherwise the best sellers under their own honest title (the W15 fallback).
     */
    const ranked = data.trending ? trendingOrBest(data.trending, categories.bestSellers) : null;
    const products = ranked ? ranked.products : categories.bestSellers;
    if (products.length < 3) return <Empty context={context} section={section} reason="few_products" />;
    /** An honest default title (W15): "Best sellers" only once the shop's rank is based on real sales. */
    const honest = categories.bestSellersRankedBy === "sales" ? t("bestSellers") : t("mostViewed");
    return (
        <BestSellers
            products={products}
            title={own(settings, "title", context) ?? (ranked?.trending ? t("trending") : honest)}
            titleAttrs={mark(context, section, "title")}
            count={settingCount(settings.count, 9, 3, 9)}
        />
    );
}

function CategoryRailsSection({ data, settings, section, context, zone }: SectionArgs<HomeCategories>) {
    const { rails } = planCategorySections(data.lists, {
        grids: offerGridCount(zone),
        rails: settingCount(settings.max_rails, 3, 1, 6),
    });
    if (rails.length === 0) return <Empty context={context} section={section} reason="few_products" />;
    return (
        <>
            {rails.map(({ node, products }) => (
                <ProductRail
                    key={node.id}
                    title={node.name}
                    href={node.href}
                    products={products}
                    variant={settings.card === "plain" ? "plain" : "boxed"}
                />
            ))}
        </>
    );
}

function CollectionsSection({ data, settings, section, context }: SectionArgs<HomeRails>) {
    const t = useTranslations("bazaar.home");
    if (data.collections.length === 0 && data.featured.length === 0) {
        return <Empty context={context} section={section} reason="few_products" />;
    }
    return (
        <>
            {data.collections.map((rail) => (
                <ProductRail key={rail.href} title={rail.title} icon={ThumbsUp} href={rail.href} products={rail.products} />
            ))}
            <ProductRail
                title={own(settings, "featured_title", context) ?? t("featured", { shop: context.shell.brand.name })}
                titleAttrs={mark(context, section, "featured_title")}
                icon={ThumbsUp}
                href={routes.products.generate(undefined, { featured: "1" })}
                products={data.featured}
            />
        </>
    );
}

function TopRatedSection({ data, settings, section, context }: SectionArgs<HomeRails>) {
    const t = useTranslations("bazaar.home");
    const rated = topRated(unique([...data.featured, ...data.newest]), 4, ratingFloor(settings.min_rating));
    if (rated.length === 0) return <Empty context={context} section={section} reason="few_rated" />;
    return (
        <ProductRail
            title={own(settings, "title", context) ?? t("topRated")}
            titleAttrs={mark(context, section, "title")}
            icon={Star}
            products={rated}
        />
    );
}

function BrandsSection({ data, settings, section, context }: SectionArgs<HomeRails>) {
    const brands = brandRow(data.brands, settings.logos_only === true);
    if (brands.length < 3) return <Empty context={context} section={section} reason="few_brands" />;
    return (
        <BrandRow
            shop={context.shell.brand.name}
            brands={brands}
            title={own(settings, "title", context)}
            titleAttrs={mark(context, section, "title")}
        />
    );
}

function NewestSection({ data, settings, section, context }: SectionArgs<HomeRails>) {
    const t = useTranslations("bazaar.home");
    const products = data.newest.slice(0, settingCount(settings.count, 12, 4, 12));
    if (products.length === 0) return <Empty context={context} section={section} reason="few_products" />;
    return (
        <ProductRail
            title={own(settings, "title", context) ?? t("newest")}
            titleAttrs={mark(context, section, "title")}
            icon={Sparkles}
            href={routes.products.generate(undefined, { sort: "newest" })}
            products={products}
        />
    );
}

/**
 * Shoppers get no server data here (the home is cached per shop): the rail reads the account's list
 * or this browser's list itself once the session hole lands. Only the editor's canvas loads the list
 * on the server, to show the empty placeholder.
 */
function RecentSection({ data, settings, section, context }: SectionArgs<CardProduct[] | null | undefined>) {
    const t = useTranslations("bazaar.home");
    /** The editor is not a shopper: it has no browsing history to show, so it sees what the block is. */
    if (context.edit && !data?.length) return <Empty context={context} section={section} reason="recently_viewed" />;
    return (
        <RecentlyViewedRail
            initial={data}
            title={own(settings, "title", context) ?? t("recent")}
            subtitle={own(settings, "subtitle", context) ?? t("recentSubtitle")}
            titleAttrs={mark(context, section, "title")}
            subtitleAttrs={mark(context, section, "subtitle")}
            href={routes.account.recentlyViewed.generate()}
        />
    );
}

/** A collection rail's data: the collection as the API resolved it (public, this shop) and its products. */
interface CollectionRailData {
    title: string;
    href: string;
    products: CardProduct[];
}

function CollectionRailSection({ data, settings, section, context }: SectionArgs<CollectionRailData | null>) {
    if (settingRef(settings.collection) === null) return <Empty context={context} section={section} reason="pick_collection" />;
    if (!data) return <Empty context={context} section={section} reason="collection_missing" />;
    if (data.products.length === 0) return <Empty context={context} section={section} reason="collection_empty" />;
    return (
        <ProductRail
            title={own(settings, "title", context) ?? data.title}
            titleAttrs={mark(context, section, "title")}
            icon={ThumbsUp}
            href={data.href}
            products={data.products}
            variant={settings.card === "boxed" ? "boxed" : "plain"}
        />
    );
}

/** A category picked by id: the menu tree's node (icon, children), else the API's resolved name + slug. */
function pickedCategory(context: HomeContext, id: number) {
    const node = findCategoryNode(context.shell.tree, id);
    if (node) return node;
    const ref = context.refs.categories[String(id)];
    return ref ? { id, name: ref.name, href: routes.category.generate({ slug: ref.slug }), icon: null, children: [] } : null;
}

interface CategoryRailData {
    name: string;
    href: string;
    products: CardProduct[];
}

function CategoryRailSection({ data, settings, section, context }: SectionArgs<CategoryRailData | null>) {
    if (settingRef(settings.category) === null) return <Empty context={context} section={section} reason="pick_category" />;
    if (!data || data.products.length === 0) return <Empty context={context} section={section} reason="category_empty" />;
    return (
        <ProductRail
            title={own(settings, "title", context) ?? data.name}
            titleAttrs={mark(context, section, "title")}
            href={data.href}
            products={data.products}
            variant={settings.card === "plain" ? "plain" : "boxed"}
        />
    );
}

function CategorySpotlightSection({ data, settings, section, context }: SectionArgs<CardProduct[] | null>) {
    const id = settingRef(settings.category);
    if (id === null) return <Empty context={context} section={section} reason="pick_category" />;
    const category = pickedCategory(context, id);
    if (!category || !data || data.length === 0) {
        return <Empty context={context} section={section} reason="category_empty" />;
    }
    return (
        <CategorySpotlight
            category={category}
            title={own(settings, "title", context)}
            titleAttrs={mark(context, section, "title")}
            products={data}
            subcategories={settings.subcategories === false ? [] : category.children.slice(0, 10)}
            surface={toneClasses(settings.tone, "accent_soft")}
        />
    );
}

function StorySection({ settings, section, context }: SectionArgs<undefined>) {
    const mediaId = (settings.image as { media_id?: number } | null | undefined)?.media_id;
    const image = mediaId ? (context.refs.media[String(mediaId)] ?? null) : null;
    const title = own(settings, "title", context);
    const body = own(settings, "body", context);
    if (!image && !title && !body) return <Empty context={context} section={section} reason="story_empty" />;
    return (
        <Story
            image={image}
            alt={title ?? context.shell.brand.name}
            title={title}
            body={body}
            cta={own(settings, "cta", context)}
            link={sectionHref(settings.link, context.refs)}
            imageEnd={settings.layout === "image_end"}
            surface={toneClasses(settings.tone, "muted")}
            imageSlot={Boolean(context.edit)}
            attrs={{
                title: mark(context, section, "title"),
                body: mark(context, section, "body"),
                cta: mark(context, section, "cta"),
            }}
        />
    );
}

function ServiceBadgesSection({ settings, section, context }: SectionArgs<undefined>) {
    const t = useTranslations("bazaar.home");
    const items = badgeItems(settings.items, context.locale, BADGE_ICON_NAMES);
    if (items.length === 0) return <Empty context={context} section={section} reason="badges_empty" />;
    return (
        <ServiceBadges
            label={t("badges", { shop: context.shell.brand.name })}
            items={items}
            surface={toneClasses(settings.tone, "muted")}
        />
    );
}

interface SectionArgs<Data> {
    data: Data;
    settings: Settings;
    section: SectionInstance;
    context: HomeContext;
    zone: SectionInstance[];
}

/** Adapts a section component to the runtime's renderer props (the loader's data typed per section). */
function render<Data>(Section: (props: SectionArgs<Data>) => ReactNode): HomeRenderer["Component"] {
    return ({ data, settings, section, context, zone }) => (
        <Section data={data as Data} settings={settings} section={section} context={context} zone={zone} />
    );
}

/** Today's per-request group loaders (each fetched once, whichever sections read it). */
const top = { load: () => homeTop() };
const categories = { load: (ctx: HomeContext) => homeCategories(ctx.shell.tree) };
const rails = { load: () => homeRails() };

export const HOME_RENDERERS: Record<string, HomeRenderer> = {
    "bazaar.promo_strip": { ...top, Component: render(PromoStripSection) },
    "bazaar.shortcuts": {
        Component: ({ settings }) => <Shortcuts accountLinks={settings.account_links !== false} />,
    },
    "bazaar.deals_rail": { ...top, Component: render(DealsSection) },
    "bazaar.offer_grids": { ...categories, Skeleton: CategoryBlocksSkeleton, Component: render(OfferGridsSection) },
    "bazaar.category_tiles": { ...categories, Component: render(CategoryTilesSection) },
    "bazaar.best_sellers": {
        load: async (ctx, settings): Promise<BestSellersData> => {
            const trending = rankSetting(settings.rank) === "trending";
            const [list, rising] = await Promise.all([
                homeCategories(ctx.shell.tree),
                trending ? sortedProducts("trending", settingCount(settings.count, 9, 3, 9)) : Promise.resolve(null),
            ]);
            return { categories: list, trending: rising };
        },
        Component: render(BestSellersSection),
    },
    "bazaar.category_rails": { ...categories, Component: render(CategoryRailsSection) },
    "bazaar.home_collections": { ...rails, Skeleton: RailsSkeleton, Component: render(CollectionsSection) },
    "bazaar.top_rated": { ...rails, Component: render(TopRatedSection) },
    "bazaar.brands": { ...rails, Component: render(BrandsSection) },
    "bazaar.newest_rail": { ...rails, Component: render(NewestSection) },
    "bazaar.recently_viewed": {
        load: (ctx: HomeContext) => (ctx.edit ? homeRecent() : Promise.resolve(undefined)),
        Component: render(RecentSection),
    },
    "bazaar.trust_strip": {
        load: async (ctx) => ({ top: await homeTop(), rails: await homeRails(), categories: countNodes(ctx.shell.tree) }),
        Component: ({ data, settings, context }) => {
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
                    surface={toneClasses(settings.tone, "muted")}
                />
            );
        },
    },
    "bazaar.collection_rail": {
        Skeleton: RailsSkeleton,
        load: async (ctx, settings): Promise<CollectionRailData | null> => {
            const id = settingRef(settings.collection);
            const ref = id === null ? undefined : ctx.refs.collections[String(id)];
            if (!ref) return null;
            return {
                title: ref.title,
                href: routes.collection.generate({ slug: ref.slug }),
                products: await collectionProducts(ref.slug, settingCount(settings.count, 12, 4, 16)),
            };
        },
        Component: render(CollectionRailSection),
    },
    "bazaar.category_rail": {
        Skeleton: RailsSkeleton,
        load: async (ctx, settings): Promise<CategoryRailData | null> => {
            const id = settingRef(settings.category);
            const category = id === null ? null : pickedCategory(ctx, id);
            if (id === null || !category) return null;
            const sort = categoryRailSort(settings.sort);
            const limit = settingCount(settings.count, 12, 4, 16);
            /**
             * Trending in this category (W16), else its best sellers: the rail keeps the category's name
             * either way. Both lists are read at once, so a cold cache costs one round trip, not two.
             */
            let products: CardProduct[];
            if (sort === "trending") {
                const [trend, best] = await Promise.all([
                    categoryProducts(id, "trending", limit),
                    categoryProducts(id, "popularity", limit),
                ]);
                products = trendingOrBest(trend, best).products;
            } else {
                products = await categoryProducts(id, sort, limit);
            }
            return { name: category.name, href: categoryRailHref(id, sort), products };
        },
        Component: render(CategoryRailSection),
    },
    "bazaar.category_spotlight": {
        Skeleton: CategoryBlocksSkeleton,
        load: async (ctx, settings) => {
            const id = settingRef(settings.category);
            const category = id === null ? null : pickedCategory(ctx, id);
            if (id === null || !category) return null;
            return spotlightProducts(id, category.children.map((child) => child.id).join(","));
        },
        Component: render(CategorySpotlightSection),
    },
    "bazaar.for_you_rail": {
        Skeleton: RailsSkeleton,
        load: async (ctx, settings): Promise<ForYouData> => {
            const limit = settingCount(settings.count, 12, 6, 24);
            if (settings.fallback === "newest") return { products: await sortedProducts("newest", limit), rankedBy: null };
            const [products, categories] = await Promise.all([
                sortedProducts("popularity", limit),
                homeCategories(ctx.shell.tree),
            ]);
            return { products, rankedBy: categories.bestSellersRankedBy ?? null };
        },
        Component: render(ForYouSection),
    },
    "bazaar.story": { Component: render(StorySection) },
    "bazaar.service_badges": { Component: render(ServiceBadgesSection) },
};
