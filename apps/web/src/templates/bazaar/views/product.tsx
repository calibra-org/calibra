import { useLocale, useTranslations } from "next-intl";

import { LocaleAlternate } from "#/components/layout/locale-alternate";
import { JsonLd } from "#/components/seo/json-ld";
import { Zone } from "#/composer/runtime/render-zone";
import { pageSetting } from "#/composer/runtime/resolve-design";
import type { ResolvedDesign } from "#/composer/runtime/types";
import type { CardProduct } from "#/lib/client/card-product";
import type { ProductPageModel } from "#/lib/page-models/product";
import { productImageSrc } from "#/lib/product-image";
import { routes } from "#/lib/routes";

import { BAZAAR_KIT } from "../composer/kit";
import { leadingWithoutLoad } from "../composer/product/blocks";
import type { ProductContext, ProductShell } from "../composer/product/context";
import { PRODUCT_RENDERERS } from "../composer/product/sections";
import type { CategoryNode } from "../lib/category-tree";
import { BuyBox, MiniBuyBox, PriceDropLink, StickyBuyBar, StockLine } from "../pdp/buy-box";
import { Gallery } from "../pdp/gallery";
import { PdpToolbar } from "../pdp/pdp-toolbar";
import { dealEnd, productBrand, purchaseProduct } from "../pdp/product-facts";
import { BUY_BOX_STICKY, PDP_CRUMBS, ProductFrame, SERVICES_CARD, SERVICES_ROWS } from "../pdp/product-frame";
import { PurchaseProvider } from "../pdp/purchase";
import { PurchaseSheets } from "../pdp/purchase-sheets";
import type { ReviewAuthor } from "../pdp/reviews";
import { useSectionItems } from "../pdp/section-items";
import { SectionNav } from "../pdp/section-nav";
import { ServiceRows } from "../pdp/service-rows";
import { ShareButton } from "../pdp/share-button";
import { DealStrip, KeyFeatures, TitleBlock } from "../pdp/title-block";
import { VariantPicker } from "../pdp/variant-picker";
import { HeartButton } from "../product/heart-button";
import { RecordView } from "../product/recently-viewed-rail";
import { Breadcrumbs } from "../ui/layout";

/**
 * Everything the product page renders. PUBLIC only: the page is cached per shop and served to every
 * shopper. The shopper's own parts are holes and client state: the viewer (signed in, their alerts,
 * the review form's prefill) is seeded into the query cache by the page's viewer hole
 * (`usePdpViewer`), the shipping row streams in (`ServiceRows`), and the recently viewed rail loads
 * in the browser (`useRecentlyViewed` with no server list).
 */
export interface ProductViewData {
    model: ProductPageModel;
    tree: CategoryNode[];
    related: CardProduct[];
    moreFromBrand: CardProduct[];
    /** W2 "Shoppers who viewed this also viewed" (empty: the rail hides or shows W1's list). */
    alsoViewed: CardProduct[];
    /** W3 "Goes well with this". */
    goesWith: CardProduct[];
    /** Always `undefined` here: the rail reads the account list or this browser's list itself. */
    recent?: undefined;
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
 *
 * **Loading:** `ProductSkeleton` fills the same `ProductFrame`; what changes here changes there.
 */
export function ProductView({ data, design }: { data: ProductViewData; design: ResolvedDesign }) {
    const t = useTranslations("bazaar.pdp");
    const locale = useLocale();
    const { model } = data;
    const { product, stats } = model;
    const name = product.name ?? "";
    const href = routes.product.generate({ slug: product.slug ?? String(product.id) });
    const brand = productBrand(product);
    const category = model.categoryTrail.at(-1) ?? null;
    const image = model.gallery[0]?.url ?? productImageSrc(product);
    const digital = Boolean(product.downloadable || product.virtual);
    const services = <ServiceRows warranty={product.warranty} digital={digital} price={product.effective_price ?? 0} />;
    /** The shopper's part (name, email, signed in) is filled in on the client from the viewer hole. */
    const author: ReviewAuthor = {
        productId: product.id,
        href,
        name: null,
        email: null,
        allowed: product.reviews_allowed,
        signedIn: false,
        customerId: null,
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
    const sections = useSectionItems(detailSections, {
        description: Boolean(model.descriptionHtml),
        specs: model.specCount > 0,
        reviews: stats.count,
    });
    const dealEndsAt = dealEnd(product);

    return (
        <PurchaseProvider
            value={{
                product: purchaseProduct(product),
                axes: model.axes,
                variations: model.variations,
                lowStockCount: model.lowStockCount,
                suggestions: data.related.slice(0, 4),
            }}
        >
            <LocaleAlternate path={routes.product.generate({ slug: product.id })} />
            {model.jsonLd ? <JsonLd data={model.jsonLd} /> : null}
            <PdpToolbar tree={data.tree} name={name} />

            <ProductFrame
                crumbs={
                    <Breadcrumbs
                        items={model.categoryTrail.map((crumb) => ({ label: crumb.name, href: crumb.href }))}
                        className={PDP_CRUMBS}
                    />
                }
                gallery={<Gallery images={model.gallery} name={name} actions={actions} />}
                info={
                    <>
                        {dealEndsAt ? (
                            <DealStrip endsAt={dealEndsAt} deal={product.deal ?? null} className="lg:order-first" />
                        ) : null}
                        <TitleBlock
                            name={name}
                            brand={brand}
                            category={category}
                            stats={stats}
                            featured={product.featured}
                            sample={product.is_sample === true}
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
                        <section aria-label={t("services")} className={SERVICES_CARD}>
                            <StockLine />
                            <div className={SERVICES_ROWS}>{services}</div>
                        </section>
                        <PriceDropLink className="self-start lg:hidden" />
                    </>
                }
                buyBox={<BuyBox services={services} className={BUY_BOX_STICKY} />}
                details={
                    <>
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
                    </>
                }
                aside={
                    <aside className="hidden lg:col-span-3 lg:block" aria-label={t("buyBox")}>
                        <MiniBuyBox image={image} className="sticky top-[calc(var(--sticky-top)+4rem)]" />
                    </aside>
                }
                rails={
                    <>
                        <RecordView productId={product.id} />
                        <Zone
                            page="product"
                            zone="rails"
                            design={design}
                            context={context}
                            renderers={PRODUCT_RENDERERS}
                            kit={BAZAAR_KIT}
                            eager={leadingWithoutLoad(railSections, PRODUCT_RENDERERS)}
                        />
                    </>
                }
            />

            <StickyBuyBar />
            <PurchaseSheets image={image} />
        </PurchaseProvider>
    );
}
