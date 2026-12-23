import type { SectionInstance } from "@raayti/composer";
import { Flame, type LucideIcon, Sparkles, Star } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";

import { renderPlan } from "#/composer/runtime/plan";
import { SectionFrame } from "#/composer/runtime/render-zone";
import { resolveDesign } from "#/composer/runtime/resolve-design";
import type { ResolvedDesign } from "#/composer/runtime/types";
import type { CatalogParams } from "#/lib/catalog-query";
import { getMoneyConfig } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import type { CategoryLandingModel } from "#/lib/page-models/catalog";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";

import { type CardRows, TYPICAL_CARD } from "../catalog/card-rows";
import { categoryListingHref } from "../catalog/category-href";
import { loadCategoryView } from "../catalog/category-view";
import { withDefaultSort } from "../catalog/design-settings";
import {
    FILTERS_BELOW_CHIPS,
    LANDING_PAGE,
    PAGE_COUNT,
    PAGE_HEAD,
    PAGE_TITLE,
    RANKED_COLUMN,
    RANKED_ITEM,
    RANKED_ROWS,
    RANKED_SECTION,
} from "../catalog/frame";
import { SubcategoryChips, SubcategoryTiles } from "../catalog/landing-parts";
import { loadListingChrome, loadListingFacts, majorSpan } from "../catalog/listing-chrome";
import { landingShape, type LandingShape } from "../catalog/listing-shape";
import { ListingSkeleton } from "../catalog/listing-skeleton";
import { BAZAAR_KIT } from "../composer/kit";
import type { ListingContext } from "../composer/listing/context";
import { BANNERS_ASPECT, LISTING_RENDERERS } from "../composer/listing/sections";
import { localText } from "../composer/product/blocks";
import { BANNER_BOX_CLASS, bannerAspectStyle } from "../home/banner-art";
import { rankSetting } from "../lib/home";
import { bestSellersInKey } from "../lib/rank-title";
import {
    CARD_DETAILS,
    CARD_FRAME,
    CARD_IMAGE_BOX,
    CARD_TITLE,
    RAIL_ITEM,
    RAIL_SECTION,
    RAIL_SECTION_BOXED,
} from "../product/card-frame";
import { DealsRailSkeleton, ProductCardSkeleton } from "../product/skeletons";
import { getBazaarShell } from "../shell/load-shell";
import { Skeleton, SkeletonText } from "../ui/feedback";
import { Breadcrumbs, Container, SectionHeader } from "../ui/layout";

import { type CategoryViewData, LandingHead } from "./category";

/** Cards of a rail that can be on screen at once (the rest are past its edge). */
const RAIL_CARDS = 8;

/**
 * `/category/<slug>` while it loads. The cached category tree already says which page is coming: a
 * category with sub-categories opens its landing, a leaf its product grid. An unknown slug never
 * gets here: the page answers it first.
 */
export async function CategorySkeleton({ slug }: { slug: string }) {
    const data = await loadCategoryView(slug);
    if (!data) return null;
    return data.node.children.length > 0 ? <CategoryLandingSkeleton data={data} /> : <CategoryListingSkeleton data={data} />;
}

/**
 * A category's product grid while it loads. `params` (a filtered URL) makes the count, price span and
 * card rows unknown: they belong to the whole category, not to this selection.
 */
export async function CategoryListingSkeleton({ data, params }: { data: CategoryViewData; params?: CatalogParams }) {
    const [design, chrome] = await Promise.all([resolveDesign("bazaar"), loadListingChrome()]);
    const facts = params
        ? {}
        : await loadListingFacts({ ...withDefaultSort({}, chrome.defaultSort), category: String(data.id) } as Parameters<
              typeof loadListingFacts
          >[0]);
    const children = data.node.children;
    return (
        <ListingSkeleton
            {...chrome}
            {...facts}
            crumbs={data.crumbs}
            title={data.node.name}
            params={params}
            fixed={{ category: String(data.id) }}
            className={children.length > 0 ? FILTERS_BELOW_CHIPS : undefined}
            empty={{ categories: children.length > 0 ? children : data.roots }}
            above={
                <>
                    <SubcategoryChips nodes={children} />
                    <ZoneSkeleton zone="above_grid" design={design} data={data} shape={null} total={facts.total ?? 0} />
                </>
            }
        />
    );
}

/** A category landing while it loads: the shop's own blocks in their order, each on its real frame. */
async function CategoryLandingSkeleton({ data }: { data: CategoryViewData }) {
    const [design, shape, money] = await Promise.all([resolveDesign("bazaar"), landingShape(data.id), getMoneyConfig()]);
    return (
        <Container className={LANDING_PAGE}>
            <div aria-busy="true" className="contents">
                <LoadingText />
                <Breadcrumbs items={data.crumbs} />
                {shape ? (
                    <LandingHead name={data.node.name} total={shape.total} pathname={data.pathname} />
                ) : (
                    <header className={PAGE_HEAD}>
                        <h1 className={PAGE_TITLE}>{data.node.name}</h1>
                        <SkeletonText className={PAGE_COUNT} widths={["w-16"]} />
                    </header>
                )}
                <ZoneSkeleton
                    zone="landing"
                    design={design}
                    data={data}
                    shape={shape}
                    total={shape?.total ?? 0}
                    price={majorSpan(shape?.price ?? null, money)}
                    currency={money.symbol}
                />
            </div>
        </Container>
    );
}

function LoadingText() {
    const t = useTranslations("bazaar.common");
    return <output className="sr-only">{t("loading")}</output>;
}

/**
 * A zone of the shop's design with its products missing. Blocks made of what the category tree and
 * the design already hold (tiles, price shortcuts, texts, "see all") render for real through their own
 * renderers; the product blocks draw their frame with card placeholders; one known to be empty is left
 * out, as on the page.
 */
async function ZoneSkeleton({
    zone,
    design,
    data,
    shape,
    total,
    price = null,
    currency = "",
}: {
    zone: string;
    design: ResolvedDesign;
    data: CategoryViewData;
    shape: LandingShape | null;
    total: number;
    price?: CategoryLandingModel["price"];
    currency?: string;
}) {
    const sections = design.document.pages.listing?.zones[zone] ?? [];
    if (sections.length === 0) return null;
    const [locale, shell] = await Promise.all([getLocale(), getBazaarShell()]);
    const context: ListingContext = {
        page: "listing",
        locale,
        refs: design.refs,
        edit: null,
        shell: {
            brand: shell.brand,
            category: data,
            landing: {
                total,
                price,
                currency,
                popularRankedBy: shape?.rankedBy ?? "engagement",
                deals: [],
                popular: [],
                newest: [],
                featured: [],
                tileImages: {},
            },
            total,
        },
    };
    const plan = renderPlan(sections, {
        eager: 0,
        edit: false,
        known: (type) => Object.hasOwn(LISTING_RENDERERS, type),
    });
    return plan.map(({ section, ordinal, hideMobile, hideDesktop }) => (
        <SectionFrame
            key={section.id}
            section={section}
            zone={zone}
            kit={BAZAAR_KIT}
            edit={false}
            hideMobile={hideMobile}
            hideDesktop={hideDesktop}
        >
            <BlockSkeleton section={section} ordinal={ordinal} zone={sections} context={context} shape={shape} />
        </SectionFrame>
    ));
}

function BlockSkeleton({
    section,
    ordinal,
    zone,
    context,
    shape,
}: {
    section: SectionInstance;
    ordinal: number;
    zone: SectionInstance[];
    context: ListingContext;
    shape: LandingShape | null;
}) {
    const t = useTranslations("bazaar.catalog");
    const { category } = context.shell;
    const name = category.node.name;
    const custom = localText(section.settings.title, context.locale);
    const typical = Array.from({ length: RAIL_CARDS }, () => TYPICAL_CARD);
    switch (section.type) {
        case "bazaar.cat_subcategories":
            return <SubcategoryTiles title={custom ?? t("shopByCategory")} nodes={category.tiles} picturesPending />;
        case "bazaar.cat_deals": {
            const cards = shape?.deals ?? typical;
            if (cards.length === 0) return null;
            return (
                <DealsRailSkeleton
                    title={custom ?? t("dealsIn", { name })}
                    href={categoryListingHref(category.pathname, { on_sale: "1" })}
                    countdown={cards.some((card) => card.countdown)}
                    count={Math.min(cards.length, RAIL_CARDS)}
                    sold={cards.some((card) => card.sold)}
                />
            );
        }
        case "bazaar.cat_ranked": {
            const count = shape?.ranked ?? RANKED_ROWS * 4;
            const known = rankSetting(section.settings.rank) !== "trending" && shape !== null;
            const title = custom ?? (known ? t(bestSellersInKey(shape.rankedBy), { name }) : undefined);
            return (
                <RankedListSkeleton
                    title={title}
                    count={count}
                    href={categoryListingHref(category.pathname, { sort: "popularity" })}
                />
            );
        }
        case "bazaar.cat_newest":
            return (
                <RailSkeleton
                    title={custom ?? t("newestIn", { name })}
                    icon={Sparkles}
                    cards={shape?.newest ?? typical}
                    href={categoryListingHref(category.pathname, { sort: "newest" })}
                />
            );
        case "bazaar.cat_featured":
            return (
                <RailSkeleton
                    title={custom ?? t("featuredIn", { name })}
                    icon={Star}
                    cards={shape?.featured ?? typical}
                    href={categoryListingHref(category.pathname, { featured: "1" })}
                    boxed
                />
            );
        case "bazaar.cat_collection": {
            const ref = section.settings.collection as { id: number } | null | undefined;
            const collection = ref ? context.refs.collections[String(ref.id)] : undefined;
            if (!collection) return null;
            return (
                <RailSkeleton
                    title={custom ?? collection.title}
                    icon={Sparkles}
                    cards={typical}
                    href={routes.collection.generate({ slug: collection.slug })}
                />
            );
        }
        case "bazaar.cat_banners": {
            const slides = section.settings.slides;
            if (!Array.isArray(slides) || slides.length === 0) return null;
            const phone = slides.some((slide: { mobile_image?: unknown }) => Boolean(slide.mobile_image));
            return (
                <div style={bannerAspectStyle(BANNERS_ASPECT.desktop, phone ? BANNERS_ASPECT.mobile : BANNERS_ASPECT.desktop)}>
                    <Skeleton className={cn("w-full rounded-banner", BANNER_BOX_CLASS)} />
                </div>
            );
        }
        default: {
            const { Component } = LISTING_RENDERERS[section.type]!;
            return (
                <Component
                    section={section}
                    settings={section.settings}
                    context={context}
                    data={undefined}
                    ordinal={ordinal}
                    zone={zone}
                />
            );
        }
    }
}

/** A `ProductRail` whose heading and link are known and whose cards are not. */
function RailSkeleton({
    title,
    icon,
    cards,
    href,
    boxed = false,
}: {
    title: ReactNode;
    icon: LucideIcon;
    cards: readonly CardRows[];
    href: string;
    boxed?: boolean;
}) {
    if (cards.length === 0) return null;
    /** The tallest card sets the rail's height wherever it sits, so the last visible one stands in for those past the edge. */
    const past = cards.slice(RAIL_CARDS - 1);
    const shown = [
        ...cards.slice(0, RAIL_CARDS - 1),
        ...(past.length > 0 ? [{ rating: false, countdown: past.some((c) => c.countdown), sold: past.some((c) => c.sold) }] : []),
    ];
    return (
        <section className={cn(RAIL_SECTION, boxed && RAIL_SECTION_BOXED)}>
            <SectionHeader title={title} icon={icon} href={href} />
            <div aria-hidden="true" className="flex gap-2 overflow-hidden">
                {shown.map((card, index) => (
                    <div key={index} className={cn("shrink-0", RAIL_ITEM)}>
                        <ProductCardSkeleton variant="compact" countdown={card.countdown} sold={card.sold} />
                    </div>
                ))}
            </div>
        </section>
    );
}

/** The ranked best sellers: the ranks are known, the products are not. */
function RankedListSkeleton({ title, count, href }: { title?: string; count: number; href: string }) {
    const t = useTranslations("bazaar.common");
    const locale = useLocale();
    if (count === 0) return null;
    const columns = Array.from({ length: Math.ceil(count / RANKED_ROWS) }, (_, column) =>
        Array.from({ length: Math.min(RANKED_ROWS, count - column * RANKED_ROWS) }, (__, row) => column * RANKED_ROWS + row + 1),
    );
    return (
        <section className={RANKED_SECTION}>
            <SectionHeader title={title ?? <SkeletonText widths={["w-44"]} />} href={href} icon={Flame} linkLabel={t("seeAll")} />
            <div aria-hidden="true" className="flex gap-2 overflow-hidden">
                {columns.map((ranks) => (
                    <div key={ranks[0]} className={cn("shrink-0", RANKED_ITEM)}>
                        <div className={RANKED_COLUMN}>
                            {ranks.map((rank) => (
                                <div key={rank} className={CARD_FRAME.mini}>
                                    <span className="w-6 shrink-0 text-center text-display leading-none font-black text-accent-ink tabular-nums">
                                        {formatNumber(rank, locale)}
                                    </span>
                                    <Skeleton className={cn("shrink-0", CARD_IMAGE_BOX.mini)} />
                                    <div className={CARD_DETAILS.mini}>
                                        <SkeletonText className={CARD_TITLE} lines={2} widths={["w-11/12", "w-1/2"]} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </section>
    );
}
