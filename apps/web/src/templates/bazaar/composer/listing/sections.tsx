import type { SectionInstance, Slide } from "@raayti/composer";
import { Flame, Sparkles, Star } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { editable } from "#/composer/runtime/render-zone";
import { type CardProduct, toCardProduct } from "#/lib/client/card-product";
import { soonestSaleEnd } from "#/lib/client/countdown";
import { productRail } from "#/lib/data";
import { formatNumber } from "#/lib/format";

import { categoryListingHref } from "../../catalog/category-href";
import { PriceTiles, RankedList, SubcategoryTiles } from "../../catalog/landing-parts";
import { BannerCarousel } from "../../home/banner-carousel";
import { cn } from "../../lib/cn";
import { amountLabel, type PriceBucket, priceBuckets } from "../../lib/filter-model";
import { rankSetting, trendingOrBest } from "../../lib/home";
import { bestSellersInKey } from "../../lib/rank-title";
import { CONTAINER_SIZES } from "../../lib/section-width";
import { ProductImage } from "../../product/product-image";
import { DealsRail, ProductRail } from "../../product/product-rail";
import { ButtonLink } from "../../ui/button";
import { ChevronForward } from "../../ui/layout";
import { slidesToBanners } from "../banners/sections";
import { sectionHref } from "../links";
import {
    CollectionRail,
    type CollectionBlockData,
    emptyBlock,
    loadCollectionBlock,
    localText,
    TextBlock,
    toneClass,
} from "../product/blocks";

import type { ListingContext, ListingRenderer } from "./context";

/**
 * The category page's blocks as Composer renderers. The landing's built-in blocks are the
 * hand-written landing's parts over its one-pass model (so the default composition renders it
 * exactly, bands included); the new blocks (category hero, banners, a collection, a text block) work
 * on the landing and above the listing's grid. A block with nothing to show renders nothing for
 * shoppers and a placeholder in the editor's frame.
 */

type LandingProps = { section: SectionInstance; context: ListingContext };

/** The merchant's heading override, else the storefront's own heading. */
const titleOr = (section: SectionInstance, context: ListingContext, fallback: string) =>
    localText(section.settings.title, context.locale) ?? fallback;

function Subcategories({ section, context }: LandingProps) {
    const t = useTranslations("bazaar.catalog");
    const { category, landing } = context.shell;
    const nodes = category.tiles.map((tile) => ({ ...tile, image: tile.image ?? landing?.tileImages[tile.id] ?? null }));
    if (nodes.length === 0) return emptyBlock(context, "cat_subcategories", "noData");
    return <SubcategoryTiles title={titleOr(section, context, t("shopByCategory"))} nodes={nodes} />;
}

function Deals({ section, context }: LandingProps) {
    const t = useTranslations("bazaar.catalog");
    const { category, landing } = context.shell;
    if (!landing || landing.deals.length === 0) return emptyBlock(context, "cat_deals", "noData");
    return (
        <DealsRail
            title={titleOr(section, context, t("dealsIn", { name: category.node.name }))}
            products={landing.deals}
            endsAt={soonestSaleEnd(landing.deals)}
            href={categoryListingHref(category.pathname, { on_sale: "1" })}
        />
    );
}

function Prices({ section, context }: LandingProps) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const { category, landing } = context.shell;
    const buckets = landing ? priceBuckets(landing.price) : [];
    if (!landing || buckets.length === 0) return emptyBlock(context, "cat_price_tiles", "noData");
    const amount = (value: number) => amountLabel(value, locale, landing.currency);
    const hrefFor = (bucket: PriceBucket) =>
        categoryListingHref(category.pathname, {
            ...(bucket.min !== null ? { min: String(bucket.min) } : {}),
            ...(bucket.max !== null ? { max: String(bucket.max) } : {}),
        });
    const labelFor = (bucket: PriceBucket) => {
        if (bucket.min === null) return t("bucketUnder", { max: amount(bucket.max ?? 0) });
        if (bucket.max === null) return t("bucketOver", { min: amount(bucket.min) });
        return t("bucketBetween", { min: amount(bucket.min), max: amount(bucket.max) });
    };
    return (
        <PriceTiles title={titleOr(section, context, t("shopByPrice"))} buckets={buckets} hrefFor={hrefFor} labelFor={labelFor} />
    );
}

/**
 * The category's ranked list: best sellers, or with `rank: trending` what is rising in the category this
 * week (W16) when enough items trend, else the best sellers under their own title.
 */
function Ranked({ section, context, trending }: LandingProps & { trending: CardProduct[] | null }) {
    const t = useTranslations("bazaar.catalog");
    const { category, landing } = context.shell;
    const ranked = trendingOrBest(trending ?? [], landing?.popular ?? []);
    const products = ranked.products.slice(0, 12);
    if (products.length === 0) return emptyBlock(context, "cat_ranked", "noData");
    const bestKey = bestSellersInKey(landing?.popularRankedBy);
    const fallbackTitle = ranked.trending
        ? t("trendingIn", { name: category.node.name })
        : t(bestKey, { name: category.node.name });
    return (
        <RankedList
            title={titleOr(section, context, fallbackTitle)}
            icon={Flame}
            products={products}
            href={categoryListingHref(category.pathname, { sort: "popularity" })}
        />
    );
}

function Newest({ section, context }: LandingProps) {
    const t = useTranslations("bazaar.catalog");
    const { category, landing } = context.shell;
    if (!landing || landing.newest.length === 0) return emptyBlock(context, "cat_newest", "noData");
    return (
        <ProductRail
            title={titleOr(section, context, t("newestIn", { name: category.node.name }))}
            icon={Sparkles}
            products={landing.newest}
            href={categoryListingHref(category.pathname, { sort: "newest" })}
        />
    );
}

function Featured({ section, context }: LandingProps) {
    const t = useTranslations("bazaar.catalog");
    const { category, landing } = context.shell;
    if (!landing || landing.featured.length === 0) return emptyBlock(context, "cat_featured", "noData");
    return (
        <ProductRail
            title={titleOr(section, context, t("featuredIn", { name: category.node.name }))}
            icon={Star}
            products={landing.featured}
            href={categoryListingHref(category.pathname, { featured: "1" })}
            variant="boxed"
        />
    );
}

function SeeAll({ context }: LandingProps) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const { category, total } = context.shell;
    if (total <= 0) return emptyBlock(context, "cat_see_all", "noData");
    return (
        <ButtonLink
            href={categoryListingHref(category.pathname)}
            variant="secondary"
            size="lg"
            block
            iconEnd={<ChevronForward />}
        >
            {t("seeAllProducts", { formatted: formatNumber(total, locale), name: category.node.name })}
        </ButtonLink>
    );
}

/** The category's picture with its short copy (the merchant's, else the category description) and count. */
function CategoryHero({ section, context }: LandingProps) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const { category, total } = context.shell;
    const body = localText(section.settings.body, context.locale) ?? category.description;
    const image = category.node.image;
    const count = section.settings.show_count !== false && total > 0;
    if (!body && !image) return emptyBlock(context, "cat_banner", "noData");
    const tone =
        section.settings.tone === "default" ? "rounded-card border border-divider p-3 lg:p-4" : toneClass(section.settings.tone);
    return (
        <section aria-label={category.node.name} className={cn("flex items-center gap-3 lg:gap-4", tone)}>
            {image ? (
                <div className="relative size-16 shrink-0 overflow-hidden rounded-tile bg-surface lg:size-20">
                    <ProductImage src={image} alt="" sizes="80px" />
                </div>
            ) : null}
            <div className="flex min-w-0 flex-col gap-1">
                {body ? (
                    <p
                        {...editable(context, section.id, "body")}
                        className="line-clamp-3 text-body-sm leading-6 text-muted-foreground lg:text-body"
                    >
                        {body}
                    </p>
                ) : null}
                {count ? (
                    <span className="text-caption font-medium text-muted-foreground tabular-nums">
                        {t("results", { count: total, formatted: formatNumber(total, locale) })}
                    </span>
                ) : null}
            </div>
        </section>
    );
}

/** Wide category banners: 1800×400 artwork on desktop, 1200×600 on phones. */
export const BANNERS_ASPECT = { desktop: { width: 1800, height: 400 }, mobile: { width: 1200, height: 600 } };

function Banners({ section, context }: LandingProps) {
    const banners = slidesToBanners((section.settings.slides as Slide[] | undefined) ?? [], context.refs, context.locale);
    if (banners.length === 0) return emptyBlock(context, "cat_banners");
    const anyMobile = banners.some((banner) => banner.mobile_image !== null);
    return (
        <BannerCarousel
            shop={context.shell.brand.name}
            banners={banners}
            desktop={BANNERS_ASPECT.desktop}
            mobile={anyMobile ? BANNERS_ASPECT.mobile : BANNERS_ASPECT.desktop}
            sizes={CONTAINER_SIZES}
        />
    );
}

function Text({ section, context }: LandingProps) {
    const title = localText(section.settings.title, context.locale);
    const body = localText(section.settings.body, context.locale);
    const link = sectionHref(section.settings.link, context.refs);
    const cta = localText(section.settings.cta, context.locale);
    if (!title && !body) return emptyBlock(context, "cat_text");
    return (
        <TextBlock
            context={context}
            section={section}
            title={title}
            body={body}
            action={
                link && cta ? (
                    <ButtonLink
                        href={link}
                        variant="outline"
                        size="sm"
                        iconEnd={<ChevronForward className="size-3.5" />}
                        className="self-start"
                    >
                        <span {...editable(context, section.id, "cta")}>{cta}</span>
                    </ButtonLink>
                ) : null
            }
        />
    );
}

export const LISTING_RENDERERS: Record<string, ListingRenderer> = {
    "bazaar.cat_subcategories": { Component: ({ section, context }) => <Subcategories section={section} context={context} /> },
    "bazaar.cat_deals": { Component: ({ section, context }) => <Deals section={section} context={context} /> },
    "bazaar.cat_price_tiles": { Component: ({ section, context }) => <Prices section={section} context={context} /> },
    "bazaar.cat_ranked": {
        load: async (context, settings) =>
            rankSetting(settings.rank) === "trending"
                ? (await productRail({ category: String(context.shell.category.node.id), sort: "trending", limit: 12 })).map(
                      toCardProduct,
                  )
                : null,
        Component: ({ section, context, data }) => (
            <Ranked section={section} context={context} trending={(data as CardProduct[] | null | undefined) ?? null} />
        ),
    },
    "bazaar.cat_newest": { Component: ({ section, context }) => <Newest section={section} context={context} /> },
    "bazaar.cat_featured": { Component: ({ section, context }) => <Featured section={section} context={context} /> },
    "bazaar.cat_see_all": { Component: ({ section, context }) => <SeeAll section={section} context={context} /> },
    "bazaar.cat_banner": { Component: ({ section, context }) => <CategoryHero section={section} context={context} /> },
    "bazaar.cat_banners": { Component: ({ section, context }) => <Banners section={section} context={context} /> },
    "bazaar.cat_collection": {
        load: (context, settings) => loadCollectionBlock(context, settings),
        Component: ({ section, context, data }) => (
            <CollectionRail context={context} section={section} data={data as CollectionBlockData} variant="plain" />
        ),
    },
    "bazaar.cat_text": { Component: ({ section, context }) => <Text section={section} context={context} /> },
};
