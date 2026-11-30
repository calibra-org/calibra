import { Layers, Sparkles } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { LocaleAlternate } from "#/components/layout/locale-alternate";
import type { CardProduct } from "#/lib/client/card-product";
import { formatNumber } from "#/lib/format";
import type { ProductPageModel } from "#/lib/page-models/product";
import type { ShippingEstimateModel } from "#/lib/page-models/shipping-estimate";
import { productImageSrc } from "#/lib/product-image";

import type { CategoryNode } from "../lib/category-tree";
import { PDP_SECTIONS } from "../lib/pdp";
import { BuyBox, MiniBuyBox, PriceDropLink, StickyBuyBar, StockLine } from "../pdp/buy-box";
import { Gallery } from "../pdp/gallery";
import { PdpToolbar } from "../pdp/pdp-toolbar";
import { PurchaseProvider } from "../pdp/purchase";
import { PurchaseSheets } from "../pdp/purchase-sheets";
import { type ReviewAuthor, ReviewList, ReviewSummary } from "../pdp/reviews";
import { SectionNav } from "../pdp/section-nav";
import { ServiceRows } from "../pdp/service-rows";
import { ShareButton } from "../pdp/share-button";
import { SpecsTable } from "../pdp/specs-table";
import { DealStrip, KeyFeatures, TitleBlock } from "../pdp/title-block";
import { VariantPicker } from "../pdp/variant-picker";
import { HeartButton } from "../product/heart-button";
import { ProductRail } from "../product/product-rail";
import { RecentlyViewedRail, RecordView } from "../product/recently-viewed-rail";
import type { DeliverToData } from "../shell/deliver-to";
import { Expandable } from "../ui/expandable";
import { Breadcrumbs, Container, Separator } from "../ui/layout";

/** Everything the product page renders (loaded by the route in one pass). */
export interface ProductViewData {
    model: ProductPageModel;
    tree: CategoryNode[];
    deliverTo: DeliverToData;
    estimate: ShippingEstimateModel | null;
    related: CardProduct[];
    moreFromBrand: CardProduct[];
    /** A signed-in shopper's recently viewed list; `null` for guests (their list is in the browser). */
    recent: CardProduct[] | null;
    /** The server's clock for countdowns. */
    now: number;
}

/**
 * The bazaar product page.
 *
 * **Phones (top → bottom):** own toolbar (back · search · cart · share) → breadcrumb → swipeable
 * gallery → deal strip → brand/category + heart → title → rating chips → variant pickers → key
 * features → services card (stock, warranty, delivery) → bands → introduction (clamped) → grouped
 * specifications → reviews (summary + card scroller) → related, same brand, recently viewed. A
 * sticky buy bar (CTA + price) replaces the bottom nav.
 *
 * **Desktop:** three columns — gallery with action rail + thumbnails, info, sticky buy box — then a
 * sticky section nav over introduction / specifications / reviews with a sticky mini buy box beside
 * them, then the rails.
 */
export function ProductView({ data }: { data: ProductViewData }) {
    const t = useTranslations("bazaar.pdp");
    const tp = useTranslations("product");
    const tr = useTranslations("reviews");
    const tRecent = useTranslations("recent");
    const locale = useLocale();
    const { model, now } = data;
    const { product, stats } = model;
    const name = product.name ?? "";
    const href = `/product/${encodeURIComponent(product.slug ?? String(product.id))}`;
    const brand = product.brands?.[0]
        ? {
              name: product.brands[0].name ?? "",
              href: `/products?brand=${encodeURIComponent(product.brands[0].slug ?? String(product.brands[0].id))}`,
          }
        : null;
    const category = model.categoryTrail.at(-1) ?? null;
    const image = model.gallery[0]?.url ?? productImageSrc(product);
    const digital = Boolean(product.downloadable || product.virtual);
    const services = (
        <ServiceRows warranty={product.warranty} digital={digital} estimate={data.estimate} deliverTo={data.deliverTo} />
    );
    const author: ReviewAuthor = {
        productId: product.id,
        href,
        name: model.viewer.name,
        email: model.viewer.email,
        allowed: product.reviews_allowed,
        signedIn: model.viewer.signedIn,
        customerId: model.viewer.customerId,
    };
    const actions = (
        <>
            <HeartButton productId={product.id} name={name} variant="icon" />
            <ShareButton name={name} className="max-lg:hidden" />
        </>
    );
    const sections = [
        ...(model.descriptionHtml ? [{ id: PDP_SECTIONS.intro, label: t("introduction") }] : []),
        ...(model.specCount > 0 ? [{ id: PDP_SECTIONS.specs, label: tp("specs") }] : []),
        { id: PDP_SECTIONS.reviews, label: tp("reviews"), count: stats.count },
    ];
    /** A live curated deal counts down to its own end (and shows its allocation); else the sale's end. */
    const dealEndsAt = product.deal?.ends_at ?? (product.on_sale && product.sale_ends_at ? product.sale_ends_at : null);

    return (
        <PurchaseProvider
            value={{
                product: {
                    id: product.id,
                    name,
                    type: product.type,
                    regular_price: product.regular_price,
                    effective_price: product.effective_price,
                    on_sale: product.on_sale,
                    stock_status: product.stock_status,
                    sold_individually: product.sold_individually,
                    external_url: product.external_url,
                },
                axes: model.axes,
                variations: model.variations,
                viewer: { signedIn: model.viewer.signedIn, email: model.viewer.email },
                activeAlerts: model.activeAlerts,
                lowStockCount: model.lowStockCount,
                suggestions: data.related.slice(0, 4),
            }}
        >
            <LocaleAlternate path={`/product/${product.id}`} />
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(model.jsonLd).replace(/</g, "\\u003c") }}
            />
            <PdpToolbar tree={data.tree} name={name} />

            <Container as="section" className="pb-28 lg:pb-12">
                <Breadcrumbs
                    items={model.categoryTrail.map((crumb) => ({ label: crumb.name, href: crumb.href }))}
                    className="py-3 lg:py-4"
                />

                <div className="grid gap-4 lg:grid-cols-12 lg:gap-6 xl:gap-8">
                    <div className="lg:col-span-5">
                        <div className="lg:sticky lg:top-[calc(var(--sticky-top)+1rem)]">
                            <Gallery images={model.gallery} name={name} actions={actions} />
                        </div>
                    </div>

                    <div className="flex min-w-0 flex-col gap-5 lg:col-span-4">
                        {dealEndsAt ? (
                            <DealStrip endsAt={dealEndsAt} now={now} deal={product.deal ?? null} className="lg:order-first" />
                        ) : null}
                        <TitleBlock
                            name={name}
                            brand={brand}
                            category={category}
                            stats={stats}
                            featured={product.featured}
                            actions={<HeartButton productId={product.id} name={name} variant="icon" />}
                        />
                        <VariantPicker />
                        <KeyFeatures
                            features={product.key_features ?? []}
                            summary={model.summary}
                            hasSpecs={model.specCount > 0}
                        />
                        <section
                            aria-label={t("services")}
                            className="flex flex-col gap-1 rounded-tile border border-divider px-4 pt-3 lg:hidden"
                        >
                            <StockLine />
                            <div className="flex flex-col divide-y divide-divider">{services}</div>
                        </section>
                        <PriceDropLink className="self-start lg:hidden" />
                    </div>

                    <div className="hidden lg:col-span-3 lg:block">
                        <BuyBox services={services} className="sticky top-[calc(var(--sticky-top)+1rem)]" />
                    </div>
                </div>

                <Separator variant="band" className="mt-6" />

                <div className="lg:mt-10 lg:grid lg:grid-cols-12 lg:gap-8">
                    <div className="flex min-w-0 flex-col gap-2 lg:col-span-9">
                        <SectionNav items={sections} />

                        {model.descriptionHtml ? (
                            <section id={PDP_SECTIONS.intro} aria-labelledby="bz-intro" className="scroll-mt-32 py-4 lg:py-6">
                                <h2 id="bz-intro" className="mb-3 text-title-sm font-bold text-foreground lg:text-title">
                                    {t("introduction")}
                                </h2>
                                <Expandable moreLabel={t("readMore")} lessLabel={t("readLess")} collapsedHeight="11rem">
                                    {/* oxlint-disable-next-line react/no-danger -- operator HTML passed through the server-side allowlist sanitizer (lib/sanitize-html.ts) */}
                                    <div className="bz-rich-text" dangerouslySetInnerHTML={{ __html: model.descriptionHtml }} />
                                </Expandable>
                            </section>
                        ) : null}

                        {model.specCount > 0 ? (
                            <>
                                <Separator variant="band" className="my-0" />
                                <section
                                    id={PDP_SECTIONS.specs}
                                    aria-labelledby="bz-specs"
                                    className="scroll-mt-32 py-4 lg:border-t lg:border-divider lg:py-6"
                                >
                                    <h2 id="bz-specs" className="mb-3 text-title-sm font-bold text-foreground lg:text-title">
                                        {tp("specs")}
                                    </h2>
                                    <SpecsTable groups={model.specGroups} total={model.specCount} />
                                </section>
                            </>
                        ) : null}

                        <Separator variant="band" className="my-0" />
                        <section
                            id={PDP_SECTIONS.reviews}
                            aria-labelledby="bz-reviews"
                            className="scroll-mt-32 py-4 lg:border-t lg:border-divider lg:py-6"
                        >
                            <h2
                                id="bz-reviews"
                                className="mb-4 flex items-baseline gap-2 text-title-sm font-bold text-foreground lg:text-title"
                            >
                                {tr("title")}
                                {stats.count > 0 ? (
                                    <span className="text-body-sm font-medium text-muted-foreground">
                                        {t("reviewsCount", { count: stats.count, formatted: formatNumber(stats.count, locale) })}
                                    </span>
                                ) : null}
                            </h2>
                            <div className="flex flex-col gap-6 lg:flex-row lg:gap-10">
                                <ReviewSummary
                                    stats={stats}
                                    author={author}
                                    className="lg:sticky lg:top-[calc(var(--sticky-top)+4rem)] lg:w-64 lg:shrink-0 lg:self-start"
                                />
                                <div className="min-w-0 flex-1">
                                    <ReviewList reviews={model.reviews} stats={stats} author={author} />
                                </div>
                            </div>
                        </section>
                    </div>

                    <aside className="hidden lg:col-span-3 lg:block" aria-label={t("buyBox")}>
                        <MiniBuyBox image={image} className="sticky top-[calc(var(--sticky-top)+4rem)]" />
                    </aside>
                </div>

                <div className="flex flex-col gap-6 lg:mt-10 lg:gap-10">
                    {data.related.length > 0 ? (
                        <>
                            <Separator variant="band" className="my-0" />
                            <ProductRail
                                title={tp("related")}
                                icon={Sparkles}
                                products={data.related}
                                href={category?.href}
                                now={now}
                                variant="boxed"
                            />
                        </>
                    ) : null}
                    {brand && data.moreFromBrand.length > 0 ? (
                        <>
                            <Separator variant="band" className="my-0" />
                            <ProductRail
                                title={t("moreFromBrand", { brand: brand.name })}
                                icon={Layers}
                                products={data.moreFromBrand}
                                href={brand.href}
                                now={now}
                                variant="boxed"
                            />
                        </>
                    ) : null}
                    <RecordView productId={product.id} signedIn={model.viewer.signedIn} />
                    <RecentlyViewedRail
                        initial={data.recent}
                        excludeId={product.id}
                        title={tRecent("title")}
                        href="/account/recently-viewed"
                        now={now}
                    />
                </div>
            </Container>

            <StickyBuyBar />
            <PurchaseSheets image={image} />
        </PurchaseProvider>
    );
}
