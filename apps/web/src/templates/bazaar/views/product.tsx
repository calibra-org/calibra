import { useLocale, useTranslations } from "next-intl";

import { LocaleAlternate } from "#/components/layout/locale-alternate";
import { Zone } from "#/composer/runtime/render-zone";
import { pageSetting } from "#/composer/runtime/resolve-design";
import type { ResolvedDesign } from "#/composer/runtime/types";
import type { CardProduct } from "#/lib/client/card-product";
import type { ProductPageModel, ProductViewer } from "#/lib/page-models/product";
import type { ShippingEstimateModel } from "#/lib/page-models/shipping-estimate";
import { productImageSrc } from "#/lib/product-image";

import { BAZAAR_KIT } from "../composer/kit";
import { leadingWithoutLoad } from "../composer/product/blocks";
import type { ProductContext, ProductShell } from "../composer/product/context";
import { pdpNavEntries } from "../composer/product/nav";
import { PRODUCT_RENDERERS } from "../composer/product/sections";
import type { CategoryNode } from "../lib/category-tree";
import { PDP_SECTIONS } from "../lib/pdp";
import { BuyBox, MiniBuyBox, PriceDropLink, StickyBuyBar, StockLine } from "../pdp/buy-box";
import { Gallery } from "../pdp/gallery";
import { PdpToolbar } from "../pdp/pdp-toolbar";
import { PurchaseProvider } from "../pdp/purchase";
import { PurchaseSheets } from "../pdp/purchase-sheets";
import type { ReviewAuthor } from "../pdp/reviews";
import { SectionNav, type SectionNavItem } from "../pdp/section-nav";
import { ServiceRows } from "../pdp/service-rows";
import { ShareButton } from "../pdp/share-button";
import { DealStrip, KeyFeatures, TitleBlock } from "../pdp/title-block";
import { VariantPicker } from "../pdp/variant-picker";
import { HeartButton } from "../product/heart-button";
import { RecordView } from "../product/recently-viewed-rail";
import type { DeliverToData } from "../shell/deliver-to";
import { Breadcrumbs, Container, Separator } from "../ui/layout";

/** Everything the product page renders (loaded by the route in one pass). */
export interface ProductViewData {
    /** PUBLIC: the product and everything around it, the same for every shopper. */
    model: ProductPageModel;
    tree: CategoryNode[];
    /** PERSONAL: who is looking (alerts, review author, recently viewed recording). */
    viewer: ProductViewer;
    /** PERSONAL: the shopper's deliver-to choice (the shipping row). */
    deliverTo: DeliverToData;
    estimate: ShippingEstimateModel | null;
    related: CardProduct[];
    moreFromBrand: CardProduct[];
    /** A signed-in shopper's recently viewed list; `null` for guests (their list is in the browser). */
    recent: CardProduct[] | null;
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
 *
 * **Composer:** everything above the band is the locked buy box (key features can be switched off
 * with the page's `key_features` setting). The details column and the rails are the `details` and
 * `rails` zones of the shop's design (the classic order by default); the sticky tabs follow the
 * order of the details zone.
 */
export function ProductView({ data, design }: { data: ProductViewData; design: ResolvedDesign }) {
    const t = useTranslations("bazaar.pdp");
    const tp = useTranslations("product");
    const locale = useLocale();
    const { model } = data;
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
        name: data.viewer.name,
        email: data.viewer.email,
        allowed: product.reviews_allowed,
        signedIn: data.viewer.signedIn,
        customerId: data.viewer.customerId,
    };
    const actions = (
        <>
            <HeartButton productId={product.id} name={name} variant="icon" />
            <ShareButton name={name} className="max-lg:hidden" />
        </>
    );
    const shell: ProductShell = { data, brand, category, author };
    const context: ProductContext = { page: "product", locale, refs: design.refs, edit: design.edit, shell };
    const page = design.document.pages.product;
    const detailSections = page?.zones.details ?? [];
    const railSections = page?.zones.rails ?? [];
    const showKeyFeatures = pageSetting(design, "product", "key_features") !== false;
    const navLabel = { intro: t("introduction"), specs: tp("specs"), reviews: tp("reviews") };
    const sections: SectionNavItem[] = pdpNavEntries(detailSections, {
        description: Boolean(model.descriptionHtml),
        specs: model.specCount > 0,
    }).map((entry) => ({
        id: PDP_SECTIONS[entry.anchor],
        label: navLabel[entry.anchor],
        hideOn: entry.hideOn,
        ...(entry.anchor === "reviews" ? { count: stats.count } : {}),
    }));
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
                viewer: { signedIn: data.viewer.signedIn, email: data.viewer.email },
                activeAlerts: data.viewer.activeAlerts,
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
                            <DealStrip endsAt={dealEndsAt} deal={product.deal ?? null} className="lg:order-first" />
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
                        {showKeyFeatures ? (
                            <KeyFeatures
                                features={product.key_features ?? []}
                                summary={model.summary}
                                hasSpecs={model.specCount > 0}
                            />
                        ) : null}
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
                        <Zone
                            page="product"
                            zone="details"
                            design={design}
                            context={context}
                            renderers={PRODUCT_RENDERERS}
                            kit={BAZAAR_KIT}
                            eager={leadingWithoutLoad(detailSections, PRODUCT_RENDERERS)}
                        />
                    </div>

                    <aside className="hidden lg:col-span-3 lg:block" aria-label={t("buyBox")}>
                        <MiniBuyBox image={image} className="sticky top-[calc(var(--sticky-top)+4rem)]" />
                    </aside>
                </div>

                <div className="flex flex-col gap-6 lg:mt-10 lg:gap-10">
                    <RecordView productId={product.id} signedIn={data.viewer.signedIn} />
                    <Zone
                        page="product"
                        zone="rails"
                        design={design}
                        context={context}
                        renderers={PRODUCT_RENDERERS}
                        kit={BAZAAR_KIT}
                        eager={leadingWithoutLoad(railSections, PRODUCT_RENDERERS)}
                    />
                </div>
            </Container>

            <StickyBuyBar />
            <PurchaseSheets image={image} />
        </PurchaseProvider>
    );
}
