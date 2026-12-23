import type { SectionInstance } from "@raayti/composer";
import {
    ChevronDown,
    Images,
    Layers,
    type LucideIcon,
    MessageSquarePlus,
    MessagesSquare,
    Package,
    PenLine,
    Sparkles,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { getLocale } from "next-intl/server";
import Image from "next/image";
import type { ReactNode } from "react";

import { renderPlan } from "#/composer/runtime/plan";
import { SectionFrame } from "#/composer/runtime/render-zone";
import { pageSetting, resolveDesign } from "#/composer/runtime/resolve-design";
import type { ResolvedDesign } from "#/composer/runtime/types";
import type { ProductDetail } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { galleryImages } from "#/lib/page-models/product";
import type { ReviewStats } from "#/lib/product-detail";
import { viewAxis, initialSelection, resolvePurchase } from "#/lib/variations";
import { cn } from "#/templates/bazaar/lib/cn";

import { BAZAAR_KIT } from "../composer/kit";
import { localText } from "../composer/product/blocks";
import type { ProductContext } from "../composer/product/context";
import { DESCRIPTION_HEIGHTS, DETAILS_HEADING, DetailsFrame, RailBlock } from "../composer/product/frame";
import { PRODUCT_RENDERERS } from "../composer/product/sections";
import type { CategoryNode } from "../lib/category-tree";
import { PDP_SECTIONS, previewSpecGroups } from "../lib/pdp";
import { PARAGRAPH_GAP_REM, textHeight } from "../lib/text-fit";
import { PdpToolbar } from "../pdp/pdp-toolbar";
import { dealEnd, productBrand, purchaseProduct } from "../pdp/product-facts";
import {
    BUY_BOX,
    BUY_BOX_PRICE,
    BUY_BOX_ROWS,
    BUY_BOX_STICKY,
    BUY_BOX_TOP,
    GALLERY,
    GALLERY_SIZES,
    GALLERY_THUMBS,
    PDP_CRUMBS,
    ProductFrame,
    SERVICES_CARD,
    SERVICES_ROWS,
} from "../pdp/product-frame";
import { useSectionItems } from "../pdp/section-items";
import { SectionTabs } from "../pdp/section-tabs";
import { ServiceRows } from "../pdp/service-rows";
import { ShareButton } from "../pdp/share-button";
import { loadProductSkeleton, type ProductSkeletonModel } from "../pdp/skeleton-model";
import { SPEC_PREVIEW, SpecRows } from "../pdp/spec-rows";
import { OnlyLeft, StockLabel } from "../pdp/stock-label";
import { DealStrip, KeyFeatures, TitleBlock } from "../pdp/title-block";
import { AxisRow, choiceWords, VARIANT_AXES } from "../pdp/variant-axis";
import { HeartButton } from "../product/heart-button";
import { PriceBlock } from "../product/price-block";
import { ProductRailSkeleton } from "../product/skeletons";
import { getBazaarShell } from "../shell/load-shell";
import { EmptyState, Skeleton, SkeletonText } from "../ui/feedback";
import { Breadcrumbs, ChevronForward, StickyActionBar } from "../ui/layout";
import { buttonClasses, chipClasses } from "../ui/styles";

/** `ReviewList`'s first page. */
const REVIEWS_PAGE = 10;

/**
 * `/product/<slug>` while it loads. The product itself is the page's first (and cached) read, so
 * everything it says is already here, drawn by the page's own parts in the page's own frame: trail,
 * first photo, title, options, features, stock, price, specifications. Placeholders stand only for
 * what the page still waits for (the delivery estimate, reviews, rails) and for the button, which
 * works once the page does. Shown after a click on a product that is not cached yet; the page's own HTML
 * always has its content (`PageBoundary`).
 */
export async function ProductSkeleton({ product }: { product: ProductDetail }) {
    const [model, shell, design, locale] = await Promise.all([
        loadProductSkeleton(product),
        getBazaarShell(),
        resolveDesign("bazaar"),
        getLocale(),
    ]);
    return <ProductLoading model={model} tree={shell.tree} design={design} locale={locale} />;
}

function ProductLoading({
    model,
    tree,
    design,
    locale,
}: {
    model: ProductSkeletonModel;
    tree: CategoryNode[];
    design: ResolvedDesign;
    locale: string;
}) {
    const t = useTranslations("bazaar.pdp");
    const tc = useTranslations("bazaar.common");
    const ta = useTranslations("alerts");
    const { product, axes } = model;
    const name = product.name ?? "";
    const heart = <HeartButton productId={product.id} name={name} variant="icon" />;
    const stats: ReviewStats = {
        count: product.review_count ?? 0,
        average: product.rating_average ?? null,
        distribution: [0, 0, 0, 0, 0],
        withProsCons: 0,
    };

    /** The same resolution the buy box starts from, before the shopper has chosen anything. */
    const variations = product.variations ?? [];
    const selection = initialSelection(axes);
    const state = resolvePurchase(purchaseProduct(product), axes, variations, selection);
    const lowStock = product.low_stock_remaining ?? null;
    const stock = state.needsChoice ? product.stock_status : state.stock;
    const price = {
        effective: state.effective,
        regular: state.regular,
        onSale: state.onSale,
        soldOut: !state.needsChoice && state.stock === "out_of_stock",
    };
    const priceAlert = state.effective !== null && !state.needsChoice && product.type !== "external";

    const services = (
        <ServiceRows
            pending
            warranty={product.warranty}
            digital={Boolean(product.downloadable || product.virtual)}
            price={product.effective_price ?? 0}
        />
    );
    const stockLine = <StockLabel stock={stock} lowStockCount={state.needsChoice ? null : lowStock} />;
    const alertLine = <LineSpace className="text-body-sm">{ta("notifyPrice")}</LineSpace>;
    const dealEndsAt = dealEnd(product);
    const page = design.document.pages.product;
    const tabs = useSectionItems(page?.zones.details ?? [], {
        description: Boolean(model.descriptionHtml),
        specs: model.specCount > 0,
        reviews: stats.count,
    });
    const zone = { design, model, stats, locale };

    return (
        <div aria-busy="true" className="contents">
            <output className="sr-only">{tc("loading")}</output>
            <PdpToolbar tree={tree} name={name} />
            <ProductFrame
                crumbs={
                    <Breadcrumbs
                        items={model.trail.map((crumb) => ({ label: crumb.name, href: crumb.href }))}
                        className={PDP_CRUMBS}
                    />
                }
                gallery={
                    <GallerySkeleton
                        images={galleryImages(product)}
                        name={name}
                        actions={
                            <>
                                {heart}
                                <ShareButton name={name} className="max-lg:hidden" />
                            </>
                        }
                    />
                }
                info={
                    <>
                        {dealEndsAt ? (
                            <DealStrip endsAt={dealEndsAt} deal={product.deal ?? null} className="lg:order-first" />
                        ) : null}
                        <TitleBlock
                            name={name}
                            brand={productBrand(product)}
                            category={model.trail.at(-1) ?? null}
                            stats={stats}
                            featured={product.featured}
                            sample={product.is_sample === true}
                            actions={heart}
                        />
                        {axes.length > 0 ? (
                            <div inert className={VARIANT_AXES}>
                                {axes.map((axis) => {
                                    const view = viewAxis(variations, axes, axis, selection);
                                    return (
                                        <AxisRow
                                            key={axis.attribute_id}
                                            axis={axis}
                                            chosen={selection[axis.attribute_id]}
                                            view={view}
                                            within={choiceWords(axes, view.within, (id) => selection[id])}
                                        />
                                    );
                                })}
                            </div>
                        ) : null}
                        {pageSetting(design, "product", "key_features") !== false ? (
                            <KeyFeatures
                                features={product.key_features ?? []}
                                summary={model.summary}
                                hasSpecs={model.specCount > 0}
                            />
                        ) : null}
                        <section aria-label={t("services")} className={SERVICES_CARD}>
                            {stockLine}
                            <div className={SERVICES_ROWS}>{services}</div>
                        </section>
                        {priceAlert ? <div className="lg:hidden">{alertLine}</div> : null}
                    </>
                }
                buyBox={
                    <section aria-label={t("buyBox")} className={cn(BUY_BOX, BUY_BOX_STICKY)}>
                        <div className={BUY_BOX_TOP}>
                            {stockLine}
                            <div className={BUY_BOX_ROWS}>{services}</div>
                        </div>
                        <PriceBlock {...price} size="lg" className={cn("flex flex-col", BUY_BOX_PRICE)} />
                        <Skeleton className="mt-4 h-12 w-full rounded-control" />
                        {priceAlert ? <div className="flex flex-col pt-4">{alertLine}</div> : null}
                    </section>
                }
                details={
                    <>
                        <SectionTabs items={tabs} active={tabs[0]?.id ?? ""} inert />
                        <ZoneSkeleton name="details" {...zone} />
                    </>
                }
                rails={<ZoneSkeleton name="rails" {...zone} />}
            />
            <StickyActionBar above={lowStock !== null && stock !== "out_of_stock" ? <OnlyLeft count={lowStock} /> : null}>
                <Skeleton className="h-12 min-w-0 flex-1 rounded-control" />
                <PriceBlock {...price} size="md" className="shrink-0" />
            </StickyActionBar>
        </div>
    );
}

/** A bar as long as a label that is known but cannot be used yet, in the label's own line box. */
function LineSpace({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <span aria-hidden="true" className={cn("relative block w-fit", className)}>
            <span className="invisible">{children}</span>
            <Skeleton shape="line" className="absolute inset-x-0 top-1/2 h-[0.75em] -translate-y-1/2" />
        </span>
    );
}

/** The gallery before it can be swiped: the first photo (the same file the page asks for) and the empty strip. */
function GallerySkeleton({
    images,
    name,
    actions,
}: {
    images: ReturnType<typeof galleryImages>;
    name: string;
    actions: ReactNode;
}) {
    const locale = useLocale();
    const first = images[0];
    if (!first) return <div className="aspect-square w-full rounded-tile bg-muted" />;
    const several = images.length > 1;
    return (
        <div className={GALLERY.root}>
            <div className={GALLERY.phone}>
                <div className={GALLERY.slide}>
                    <div className={GALLERY.slideTile}>
                        <Image
                            src={first.url}
                            alt={first.alt || name}
                            fill
                            sizes={GALLERY_SIZES.phone}
                            priority
                            className={GALLERY.slideImage}
                        />
                    </div>
                </div>
                {several ? (
                    <span aria-hidden="true" className={GALLERY.counter}>
                        <Images className="size-3.5" />
                        {formatNumber(1, locale)} / {formatNumber(images.length, locale)}
                    </span>
                ) : null}
                {several ? (
                    <div aria-hidden="true" className={GALLERY.dots}>
                        {images.map((image, index) => (
                            <span key={image.mediaId} className={cn(GALLERY.dot, index === 0 ? GALLERY.dotOn : GALLERY.dotOff)} />
                        ))}
                    </div>
                ) : null}
            </div>
            <div className={GALLERY.desktop}>
                <div className={GALLERY.actions}>{actions}</div>
                <div className={GALLERY.column}>
                    <div className={GALLERY.stage}>
                        <Image
                            src={first.url}
                            alt={first.alt || name}
                            fill
                            sizes={GALLERY_SIZES.desktop}
                            priority
                            className={GALLERY.stageImage}
                        />
                    </div>
                    {several ? (
                        <div aria-hidden="true" className={GALLERY.thumbs}>
                            {images.slice(0, GALLERY_THUMBS).map((image, index) => (
                                <span
                                    key={image.mediaId}
                                    className={cn(GALLERY.thumb, index === 0 ? "border-accent" : "border-divider")}
                                >
                                    <Skeleton className="absolute inset-1.5" />
                                </span>
                            ))}
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}

interface BlockProps {
    model: ProductSkeletonModel;
    stats: ReviewStats;
    section: SectionInstance;
    zone: SectionInstance[];
    context: ProductContext;
}

/**
 * A zone of the shop's design. Blocks that need nothing but the design (badges, notes, trust, the
 * browser's own recently viewed list) render for real; the others draw their frame.
 */
function ZoneSkeleton({
    name,
    design,
    model,
    stats,
    locale,
}: {
    name: "details" | "rails";
    design: ResolvedDesign;
    model: ProductSkeletonModel;
    stats: ReviewStats;
    locale: string;
}) {
    const sections = design.document.pages.product?.zones[name] ?? [];
    const { product } = model;
    const context: ProductContext = {
        page: "product",
        locale,
        refs: design.refs,
        edit: null,
        shell: {
            brand: productBrand(product),
            category: model.trail.at(-1) ?? null,
            author: {
                productId: product.id,
                href: "",
                name: null,
                email: null,
                allowed: product.reviews_allowed,
                signedIn: false,
                customerId: null,
            },
            data: {
                model: {
                    product,
                    categoryTrail: model.trail,
                    reviews: [],
                    stats,
                    axes: model.axes,
                    variations: [],
                    gallery: [],
                    specGroups: model.specGroups,
                    specCount: model.specCount,
                    descriptionHtml: model.descriptionHtml,
                    summary: model.summary,
                    related: [],
                    relatedSource: "fallback",
                    alsoViewed: [],
                    goesWith: [],
                    goesWithCoBuy: [],
                    moreFromBrand: [],
                    lowStockCount: null,
                    jsonLd: null,
                },
                tree: [],
                related: [],
                moreFromBrand: [],
                alsoViewed: [],
                goesWith: [],
            },
        },
    };
    const plan = renderPlan(sections, { eager: 0, edit: false, known: (type) => Object.hasOwn(PRODUCT_RENDERERS, type) });
    return plan.map(({ section, ordinal, hideMobile, hideDesktop }) => (
        <SectionFrame
            key={section.id}
            section={section}
            zone={name}
            kit={BAZAAR_KIT}
            edit={false}
            hideMobile={hideMobile}
            hideDesktop={hideDesktop}
        >
            <BlockSkeleton ordinal={ordinal} section={section} zone={sections} context={context} model={model} stats={stats} />
        </SectionFrame>
    ));
}

function BlockSkeleton({ ordinal, ...props }: BlockProps & { ordinal: number }) {
    const { section, zone, context } = props;
    switch (section.type) {
        case "bazaar.pdp_description":
            return <DescriptionSkeleton {...props} />;
        case "bazaar.pdp_specs":
            return <SpecsSkeleton {...props} />;
        case "bazaar.pdp_reviews":
            return <ReviewsSkeleton {...props} />;
        case "bazaar.pdp_related":
            return <RelatedSkeleton {...props} />;
        case "bazaar.pdp_bought_together":
            return <BoughtTogetherSkeleton {...props} />;
        case "bazaar.pdp_more_from_brand":
            return <MoreFromBrandSkeleton {...props} />;
        case "bazaar.pdp_collection": {
            const ref = section.settings.collection as { id: number } | null | undefined;
            const collection = ref ? context.refs.collections[String(ref.id)] : undefined;
            if (!collection) return null;
            return <RailSkeleton title={localText(section.settings.title, context.locale) ?? collection.title} />;
        }
        default: {
            const { Component } = PRODUCT_RENDERERS[section.type]!;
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

/** Whether a details block shows anything, from what the payload says (`sections.tsx` decides the same way). */
function detailsShown({ model, context }: BlockProps) {
    return (section: SectionInstance) => {
        if (section.type === "bazaar.pdp_description") return model.descriptionHtml !== "";
        if (section.type === "bazaar.pdp_specs") return model.specCount > 0;
        if (section.type === "bazaar.pdp_note") return localText(section.settings.body, context.locale) !== null;
        if (section.type === "bazaar.pdp_badges") {
            const items = (section.settings.items as { title: unknown }[] | undefined) ?? [];
            return items.some((item) => localText(item.title, context.locale) !== null);
        }
        return true;
    };
}

/** The "read more" / "all specifications" line under a block. */
function MoreLine({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn("inline-flex items-center gap-1 self-start py-1 text-body-sm font-bold text-accent-ink", className)}
        >
            {children}
            <ChevronDown className="size-4" />
        </span>
    );
}

function DescriptionSkeleton(props: BlockProps) {
    const t = useTranslations("bazaar.pdp");
    const { section, zone, model } = props;
    if (!model.descriptionHtml) return null;
    const clamp = DESCRIPTION_HEIGHTS[String(section.settings.collapsed_height)] ?? DESCRIPTION_HEIGHTS.medium!;
    /** Typical line lengths (the safe ones that decide the clamp are shorter). */
    const height = (chars: number) => Math.min(clamp, textHeight(model.descriptionHtml, chars, PARAGRAPH_GAP_REM) ?? clamp);
    const box = (rem: number, className: string) => (
        <div aria-hidden="true" className={cn("flex-col gap-2", className)}>
            <div className="overflow-hidden" style={{ height: `${rem}rem` }}>
                <SkeletonText className="text-body leading-7" lines={Math.max(1, Math.floor(rem / 1.75))} />
            </div>
            {rem >= clamp ? <MoreLine>{t("readMore")}</MoreLine> : null}
        </div>
    );
    return (
        <DetailsFrame section={section} zone={zone} shows={detailsShown(props)} id={PDP_SECTIONS.intro}>
            <h2 className={DETAILS_HEADING}>{t("introduction")}</h2>
            {box(height(56), "flex lg:hidden")}
            {box(height(150), "hidden lg:flex")}
        </DetailsFrame>
    );
}

function SpecsSkeleton(props: BlockProps) {
    const t = useTranslations("bazaar.pdp");
    const tp = useTranslations("product");
    const locale = useLocale();
    const { section, zone, model, context } = props;
    if (model.specCount === 0) return null;
    const title = localText(section.settings.title, context.locale) ?? tp("specs");
    return (
        <DetailsFrame section={section} zone={zone} shows={detailsShown(props)} id={PDP_SECTIONS.specs}>
            <h2 className={DETAILS_HEADING}>{title}</h2>
            <div className="flex flex-col gap-3">
                <SpecRows
                    groups={previewSpecGroups(model.specGroups, SPEC_PREVIEW)}
                    heading={title}
                    aligned={model.specGroups.some((group) => group.title && group.title !== title)}
                />
                {model.specCount > SPEC_PREVIEW ? (
                    <MoreLine>
                        {t("allSpecs", { count: model.specCount, formatted: formatNumber(model.specCount, locale) })}
                    </MoreLine>
                ) : null}
            </div>
        </DetailsFrame>
    );
}

/** The reviews: headings, sort chips and the "write a review" entry are known; the numbers' bars and the texts are not. */
function ReviewsSkeleton(props: BlockProps) {
    const t = useTranslations("bazaar.pdp");
    const tr = useTranslations("reviews");
    const locale = useLocale();
    const { section, zone, stats, context } = props;
    const { allowed } = context.shell.author;
    const count = formatNumber(stats.count, locale);
    return (
        <DetailsFrame section={section} zone={zone} shows={detailsShown(props)} id={PDP_SECTIONS.reviews}>
            <h2 className="mb-4 flex items-baseline gap-2 text-title-sm font-bold text-foreground lg:text-title">
                {localText(section.settings.title, context.locale) ?? tr("title")}
                {stats.count > 0 ? (
                    <span className="text-body-sm font-medium text-muted-foreground">
                        {t("reviewsCount", { count: stats.count, formatted: count })}
                    </span>
                ) : null}
            </h2>
            <div className="flex flex-col gap-6 lg:flex-row lg:gap-10">
                <div className="flex flex-col gap-4 lg:w-64 lg:shrink-0 lg:self-start">
                    {stats.count > 0 ? (
                        <div aria-hidden="true" className="contents">
                            <SkeletonText className="text-display leading-none" widths={["w-18"]} />
                            <div className="flex flex-col gap-1">
                                <Skeleton shape="line" className="h-4.5 w-24" />
                                <SkeletonText className="text-body-sm" widths={["w-28"]} />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                {stats.distribution.map((_, index) => (
                                    <div key={index} className="flex items-center gap-2 text-body-sm">
                                        <span className="w-3 text-muted-foreground tabular-nums">
                                            {formatNumber(5 - index, locale)}
                                        </span>
                                        <span className="h-1.5 flex-1 rounded-pill bg-muted" />
                                        <span className="w-8" />
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : null}
                    <div className="flex flex-col gap-2">
                        <p className="text-body-sm text-muted-foreground">{t("shareOpinion")}</p>
                        {allowed ? (
                            <span aria-hidden="true" className={buttonClasses({ variant: "outline", block: true })}>
                                <PenLine className="size-4.5" />
                                {tr("write")}
                            </span>
                        ) : (
                            <p className="text-body-sm text-muted-foreground">{tr("disabled")}</p>
                        )}
                    </div>
                </div>
                <div className="min-w-0 flex-1">
                    {stats.count > 0 ? (
                        <ReviewCardsSkeleton total={stats.count} />
                    ) : (
                        <EmptyState
                            compact
                            icon={MessageSquarePlus}
                            title={t("noReviewsTitle")}
                            body={allowed ? tr("empty") : tr("disabled")}
                        />
                    )}
                </div>
            </div>
        </DetailsFrame>
    );
}

function ReviewCardsSkeleton({ total }: { total: number }) {
    const t = useTranslations("bazaar.pdp");
    const locale = useLocale();
    return (
        <div aria-hidden="true">
            <div className="flex flex-col gap-3 lg:hidden">
                <div className="flex gap-2 overflow-hidden">
                    {Array.from({ length: Math.min(total, 2) }, (_, index) => (
                        <div
                            key={index}
                            className="flex h-44 w-[17rem] shrink-0 flex-col gap-2.5 rounded-tile border border-divider p-3"
                        >
                            <ReviewLines />
                        </div>
                    ))}
                </div>
                <div className="flex h-12 items-center gap-2 border-y border-divider text-body font-bold text-foreground">
                    <MessagesSquare className="size-5 text-muted-foreground" />
                    <span className="flex-1">{t("allReviews", { formatted: formatNumber(total, locale) })}</span>
                    <ChevronForward className="size-4 text-muted-foreground" />
                </div>
            </div>
            <div className="hidden flex-col gap-3 lg:flex">
                <div className="flex items-center gap-2 overflow-hidden">
                    <span className="shrink-0 text-body-sm font-bold text-foreground">{t("sortBy")}</span>
                    {(["newest", "helpful", "highest", "lowest"] as const).map((sort) => (
                        <span key={sort} className={chipClasses({ active: sort === "newest" })}>
                            {t(`sort.${sort}`)}
                        </span>
                    ))}
                </div>
                <div className="flex flex-col divide-y divide-divider">
                    {Array.from({ length: Math.min(total, REVIEWS_PAGE) }, (_, index) => (
                        <div key={index} className="flex flex-col gap-2.5 py-4">
                            <ReviewLines />
                        </div>
                    ))}
                </div>
                {total > REVIEWS_PAGE ? (
                    <span className={buttonClasses({ variant: "outline", className: "self-center" })}>
                        {t("moreReviews", { formatted: formatNumber(total - REVIEWS_PAGE, locale) })}
                    </span>
                ) : null}
            </div>
        </div>
    );
}

/** One review: stars, a line of text, the reviewer's line with its thumbs. */
function ReviewLines() {
    return (
        <>
            <SkeletonText className="text-caption" widths={["w-32"]} />
            <SkeletonText className="text-body leading-7" widths={["w-3/5"]} />
            <span className="mt-auto flex h-7 items-center">
                <SkeletonText className="text-caption" widths={["w-28"]} />
            </span>
        </>
    );
}

/** A boxed rail and its band; the heading is known, the cards are not. */
function RailSkeleton({ title, icon = Sparkles, count }: { title: string; icon?: LucideIcon; count?: number }) {
    return (
        <RailBlock>
            <ProductRailSkeleton title={title} icon={icon} variant="boxed" count={count} />
        </RailBlock>
    );
}

/** Rail cards a shopper can see at once; the ones past the edge add nothing. */
const RAIL_CARDS = 8;

/** Mirrors `Related` in `composer/product/sections.tsx`, with the list's length from the payload. */
function RelatedSkeleton({ section, zone, model, context }: BlockProps) {
    const t = useTranslations("bazaar.pdp.recs");
    const own = localText(section.settings.title, context.locale);
    const recs = model.product.recs;
    if (section.settings.source === "also_viewed") {
        const viewed = recs?.also_viewed?.kind === "also_viewed" ? recs.also_viewed.ids.length : 0;
        if (viewed > 0) return <RailSkeleton title={own ?? t("alsoViewed")} count={Math.min(viewed, RAIL_CARDS)} />;
        const similarShown = zone.some(
            (other) =>
                other.id !== section.id &&
                other.type === section.type &&
                other.settings.source !== "also_viewed" &&
                !(other.hidden?.mobile && other.hidden.desktop),
        );
        if (similarShown) return null;
    }
    const similar = recs?.similar?.ids.length ?? 0;
    if (similar === 0) return null;
    const title = recs?.similar?.source === "list" ? t("similar") : t("similarFallback");
    return <RailSkeleton title={own ?? title} count={Math.min(similar, RAIL_CARDS)} />;
}

function BoughtTogetherSkeleton({ section, model, context }: BlockProps) {
    const t = useTranslations("bazaar.pdp.recs");
    const total = model.product.recs?.goes_with?.ids.length ?? 0;
    const limit = typeof section.settings.count === "number" ? section.settings.count : 4;
    if (total < 2) return null;
    return (
        <RailSkeleton
            title={localText(section.settings.title, context.locale) ?? t("goesWith")}
            icon={Package}
            count={Math.min(total, limit, RAIL_CARDS)}
        />
    );
}

function MoreFromBrandSkeleton({ section, context }: BlockProps) {
    const t = useTranslations("bazaar.pdp");
    const { brand } = context.shell;
    if (!brand) return null;
    return (
        <RailSkeleton
            title={localText(section.settings.title, context.locale) ?? t("moreFromBrand", { brand: brand.name })}
            icon={Layers}
        />
    );
}
