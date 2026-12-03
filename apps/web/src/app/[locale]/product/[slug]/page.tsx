import {
    BadgeCheck,
    CircleMinus,
    CirclePlus,
    Download,
    MessageSquareReply,
    ShieldCheck,
    ThumbsDown,
    ThumbsUp,
} from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { LocaleAlternate } from "#/components/layout/locale-alternate";
import type { GalleryImage } from "#/components/product/gallery";
import { ProductHero } from "#/components/product/product-hero";
import { ProductRail } from "#/components/product/product-rail";
import type { AxisMeta, PanelVariation } from "#/components/product/purchase-panel";
import { ReviewForm } from "#/components/product/review-form";
import { ReviewVotes } from "#/components/product/review-votes";
import { ShareButton } from "#/components/product/share-button";
import { ShippingEstimateLine } from "#/components/product/shipping-estimate";
import { RecentlyViewedSection } from "#/components/recently-viewed/recent-section";
import { RecordView } from "#/components/recently-viewed/record-view";
import { JsonLd } from "#/components/seo/json-ld";
import { Breadcrumbs, type Crumb } from "#/components/ui/breadcrumbs";
import { Badge, Stars } from "#/components/ui/misc";
import { HeartButton } from "#/components/wishlist/heart-button";
import {
    getActiveAlertsFor,
    getAttributesWithTerms,
    getCategories,
    getMe,
    getProduct,
    getReviews,
    getVariationImages,
    productRail,
    type ProductDetail,
} from "#/lib/data";
import { formatDate, formatNumber } from "#/lib/format";
import { Link, redirect } from "#/lib/i18n/navigation";
import { deepestCategory, groupSpecRows } from "#/lib/product-detail";
import { reviewAnchor } from "#/lib/review-votes";
import { encodedHref, routes } from "#/lib/routes";
import { htmlToText, sanitizeHtml } from "#/lib/sanitize-html";
import { requireTenant } from "#/lib/tenant/current-tenant";

type Params = Promise<{ locale: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { slug } = await params;
    const product = await getProduct(decodeURIComponent(slug));
    if (!product) return {};
    const description = htmlToText(product.short_description || product.description).slice(0, 160);
    const image = product.images?.[0]?.url ?? product.featured_image_url ?? undefined;
    return {
        title: product.name ?? undefined,
        description: description || undefined,
        openGraph: {
            title: product.name ?? undefined,
            description: description || undefined,
            images: image ? [{ url: image }] : undefined,
            type: "website",
        },
        alternates: { canonical: product.slug ? encodedHref(routes.product.generate({ slug: product.slug })) : undefined },
    };
}

/** Gallery entries from the detail payload: full-size for the stage, a small variant for thumbnails. */
function galleryImages(product: ProductDetail): GalleryImage[] {
    return (product.images ?? [])
        .slice()
        .sort((a, b) => a.position - b.position)
        .filter((img) => img.url)
        .map((img) => ({
            mediaId: img.media_id,
            url: img.variants?.large?.url ?? img.url!,
            thumb: img.variants?.thumbnail?.url ?? img.variants?.medium?.url ?? img.url!,
            alt: img.alt ?? "",
        }));
}

/**
 * Product page: breadcrumbs, gallery + purchase panel (variation picker with per-variation price and
 * stock), description (operator HTML, sanitized server-side), specifications, reviews (list + form),
 * and related products from the same category. Product + reviews + related stream in parallel.
 */
export default async function ProductPage({ params }: { params: Params }) {
    const { locale, slug } = await params;
    setRequestLocale(locale);
    const ref = decodeURIComponent(slug);
    const product = await getProduct(ref);
    if (!product) notFound();
    if (product.slug && ref !== product.slug)
        redirect({ href: encodedHref(routes.product.generate({ slug: product.slug })), locale });

    const allCategories = await getCategories();
    const firstCategory = deepestCategory(product.categories ?? [], allCategories);
    const relatedIds = product.related_product_ids ?? [];
    const [t, tr, tenant, reviews, attributes, variationImages, categories, me, related] = await Promise.all([
        getTranslations("product"),
        getTranslations("reviews"),
        requireTenant(),
        getReviews(product.id),
        getAttributesWithTerms(),
        product.type === "variable" ? getVariationImages(product.id) : Promise.resolve({} as Record<number, number | null>),
        Promise.resolve(allCategories),
        getMe(),
        relatedIds.length > 0
            ? productRail({ include: relatedIds.join(","), limit: 13 })
            : firstCategory
              ? productRail({ category: String(firstCategory.id), limit: 13, sort: "popularity" })
              : Promise.resolve([]),
    ]);
    const activeLocale = await getLocale();
    const activeAlerts = me ? await getActiveAlertsFor(product.id) : [];

    const attributeName = (id: number) => attributes.find((a) => a.attribute.id === id)?.attribute.name ?? "";
    const termName = (attributeId: number, termId: number) =>
        attributes.find((a) => a.attribute.id === attributeId)?.terms.find((term) => term.id === termId)?.name ?? String(termId);
    const termColor = (attributeId: number, termId: number) =>
        attributes.find((a) => a.attribute.id === attributeId)?.terms.find((term) => term.id === termId)?.color_hex ?? null;
    const links = product.attribute_links ?? [];
    const axesMeta: AxisMeta[] = links
        .filter((l) => l.used_for_variation)
        .map((l) => ({
            attributeId: l.attribute_id,
            name: attributeName(l.attribute_id),
            displayType: l.display_type ?? "button",
            terms: Object.fromEntries(l.term_ids.map((id) => [id, termName(l.attribute_id, id)])),
            colors: Object.fromEntries(l.term_ids.map((id) => [id, termColor(l.attribute_id, id)])),
        }));
    const variations: PanelVariation[] = (product.variations ?? []).map((v) => ({
        ...v,
        imageMediaId: variationImages[v.id] ?? null,
    }));

    const specRows: { label: string; value: string }[] = [
        ...links
            .filter((l) => l.visible)
            .map((l) => ({
                label: attributeName(l.attribute_id),
                value: l.term_ids.map((id) => termName(l.attribute_id, id)).join("، "),
            })),
        ...(product.custom_attributes ?? [])
            .filter((c) => c.visible)
            .map((c) => ({ label: c.name, value: c.values.join("، "), group: c.group_name ?? null })),
        ...(product.brands?.length ? [{ label: t("brand"), value: product.brands.map((b) => b.name).join("، ") }] : []),
        ...(product.sku ? [{ label: t("sku"), value: product.sku }] : []),
        ...(product.weight_grams
            ? [{ label: t("weight"), value: t("weightValue", { grams: formatNumber(product.weight_grams, activeLocale) }) }]
            : []),
        ...(product.length_mm && product.width_mm && product.height_mm
            ? [
                  {
                      label: t("dimensions"),
                      value: t("dimensionsValue", {
                          l: formatNumber(product.length_mm, activeLocale),
                          w: formatNumber(product.width_mm, activeLocale),
                          h: formatNumber(product.height_mm, activeLocale),
                      }),
                  },
              ]
            : []),
    ].filter((row) => row.label && row.value);
    const specGroups = groupSpecRows(specRows, t("otherSpecs"));
    const keyFeatures = product.key_features ?? [];

    const trail: Crumb[] = [];
    if (firstCategory) {
        const chain = [];
        let cursor = categories.find((c) => c.id === firstCategory.id);
        while (cursor) {
            chain.unshift(cursor);
            const parentId = cursor.parent_id;
            cursor = parentId ? categories.find((c) => c.id === parentId) : undefined;
        }
        for (const c of chain)
            trail.push({ label: c.name ?? "", href: routes.category.generate({ slug: c.slug ?? String(c.id) }) });
    }
    trail.push({ label: product.name ?? "" });

    const average = reviews.length > 0 ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0;
    const averageText = formatNumber(average.toFixed(1), activeLocale);
    const description = sanitizeHtml(product.description);
    const relatedProducts = related.filter((p) => p.id !== product.id).slice(0, 12);
    const image = product.images?.[0]?.url ?? product.featured_image_url;
    const jsonLd = {
        "@context": "https://schema.org",
        "@type": "Product",
        name: product.name,
        sku: product.sku ?? undefined,
        image: image ? [image] : undefined,
        description: htmlToText(product.short_description || product.description).slice(0, 500) || undefined,
        brand: product.brands?.[0]?.name ? { "@type": "Brand", name: product.brands[0].name } : undefined,
        offers: {
            "@type": "Offer",
            price: product.effective_price ?? undefined,
            priceCurrency: "IRR",
            availability:
                product.stock_status === "out_of_stock" ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
            seller: { "@type": "Organization", name: tenant.branding.name },
        },
        aggregateRating:
            reviews.length > 0
                ? { "@type": "AggregateRating", ratingValue: average.toFixed(1), reviewCount: reviews.length }
                : undefined,
    };

    return (
        <article className="space-y-12">
            <LocaleAlternate path={routes.product.generate({ slug: product.id })} />
            <JsonLd data={jsonLd} />
            <div>
                <Breadcrumbs items={trail} />
                <ProductHero
                    images={galleryImages(product)}
                    name={product.name ?? ""}
                    panel={{
                        product: {
                            id: product.id,
                            type: product.type,
                            regular_price: product.regular_price,
                            effective_price: product.effective_price,
                            on_sale: product.on_sale,
                            stock_status: product.stock_status,
                            sold_individually: product.sold_individually,
                            external_url: product.external_url,
                        },
                        links,
                        axesMeta,
                        variations,
                        viewer: { signedIn: me !== null, email: me?.user.email ?? null },
                        activeAlerts: activeAlerts.map((alert) => ({ type: alert.type, variation_id: alert.variation_id })),
                    }}
                    footer={
                        product.downloadable || product.virtual ? (
                            <p className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Download aria-hidden="true" className="size-4" />
                                {t("digital")}
                            </p>
                        ) : null
                    }
                >
                    <div className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                            {product.brands?.map((b) => (
                                <Link
                                    key={b.id}
                                    href={routes.products.generate(undefined, { brand: b.slug ?? String(b.id) })}
                                    className="text-sm font-semibold text-accent-ink hover:underline"
                                >
                                    {b.name}
                                </Link>
                            ))}
                            {product.featured ? <Badge tone="accent">{t("featured")}</Badge> : null}
                        </div>
                        <div className="flex items-start gap-3">
                            <h1 className="flex-1 text-xl leading-snug font-extrabold tracking-tight text-foreground sm:text-[1.7rem] sm:leading-snug">
                                {product.name}
                            </h1>
                            <div className="flex shrink-0 gap-2">
                                <HeartButton productId={product.id} name={product.name ?? ""} variant="plain" />
                                <ShareButton name={product.name ?? ""} />
                            </div>
                        </div>
                        {reviews.length > 0 ? (
                            <a
                                href="#reviews"
                                className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-accent-ink"
                            >
                                <Stars rating={average} label={tr("average", { rating: averageText })} />
                                <span className="font-semibold text-foreground">{averageText}</span>
                                <span aria-hidden="true">·</span>
                                <span>{tr("count", { count: reviews.length })}</span>
                            </a>
                        ) : null}
                        {keyFeatures.length > 0 ? (
                            <div className="space-y-2">
                                <h2 className="text-sm font-bold text-foreground">{t("keyFeatures")}</h2>
                                <ul className="list-disc space-y-1 ps-5 text-sm leading-7 text-muted-foreground marker:text-accent-ink">
                                    {keyFeatures.map((feature) => (
                                        <li key={feature}>{feature}</li>
                                    ))}
                                </ul>
                            </div>
                        ) : product.short_description ? (
                            <p className="leading-8 text-muted-foreground">{htmlToText(product.short_description)}</p>
                        ) : null}
                        {product.warranty ? (
                            <p className="flex items-center gap-2 text-sm text-foreground">
                                <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-success-ink" />
                                <span className="text-muted-foreground">{t("warranty")}:</span>
                                <span className="font-medium">{product.warranty}</span>
                            </p>
                        ) : null}
                        {!product.virtual ? <ShippingEstimateLine amount={product.effective_price ?? 0} /> : null}
                    </div>
                </ProductHero>
            </div>

            <div className="grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <section aria-labelledby="desc" className="rounded-xl border border-border bg-surface p-5 sm:p-8">
                    <h2 id="desc" className="mb-4 text-xl font-extrabold text-foreground">
                        {t("description")}
                    </h2>
                    {description ? (
                        // oxlint-disable-next-line react/no-danger -- operator HTML passed through the server-side allowlist sanitizer (lib/sanitize-html.ts)
                        <div className="rich-text" dangerouslySetInnerHTML={{ __html: description }} />
                    ) : (
                        <p className="text-muted-foreground">{t("noDescription")}</p>
                    )}
                </section>
                {specRows.length > 0 ? (
                    <section aria-labelledby="specs" className="self-start rounded-xl border border-border bg-surface p-5 sm:p-8">
                        <h2 id="specs" className="mb-4 text-xl font-extrabold text-foreground">
                            {t("specs")}
                        </h2>
                        <div className="space-y-6">
                            {specGroups.map((group, index) => (
                                <div key={`${group.title ?? "ungrouped"}-${index}`}>
                                    {group.title ? (
                                        <h3 className="mb-2 text-sm font-bold text-foreground">{group.title}</h3>
                                    ) : null}
                                    <dl className="divide-y divide-border text-sm">
                                        {group.rows.map((row, rowIndex) => (
                                            <div
                                                key={`${row.label}-${rowIndex}`}
                                                className="grid grid-cols-[42%_1fr] gap-3 py-3 first:pt-0"
                                            >
                                                <dt className="text-muted-foreground">{row.label}</dt>
                                                <dd className="font-medium whitespace-pre-line text-foreground">{row.value}</dd>
                                            </div>
                                        ))}
                                    </dl>
                                </div>
                            ))}
                        </div>
                    </section>
                ) : null}
            </div>

            <section
                id="reviews"
                aria-labelledby="reviews-title"
                className="grid gap-8 rounded-xl border border-border bg-surface p-5 sm:p-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
            >
                <div className="space-y-5">
                    <div className="flex flex-wrap items-center gap-4">
                        <h2 id="reviews-title" className="text-xl font-extrabold text-foreground">
                            {tr("title")}
                        </h2>
                        {reviews.length > 0 ? (
                            <span className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Stars rating={average} label={tr("average", { rating: averageText })} />
                                {tr("count", { count: reviews.length })}
                            </span>
                        ) : null}
                    </div>
                    {reviews.length === 0 ? <p className="text-muted-foreground">{tr("empty")}</p> : null}
                    <ul className="space-y-4">
                        {reviews.map((review) => (
                            <li
                                key={review.id}
                                id={reviewAnchor(review.id)}
                                className="scroll-mt-24 space-y-2 rounded-lg bg-muted p-4"
                            >
                                <div className="flex flex-wrap items-center gap-2 text-sm">
                                    <span className="font-bold text-foreground">{review.reviewer_name}</span>
                                    <Stars rating={review.rating} size={14} />
                                    {review.verified ? (
                                        <span className="inline-flex items-center gap-1 text-xs text-success-ink">
                                            <BadgeCheck aria-hidden="true" className="size-3.5" />
                                            {tr("verified")}
                                        </span>
                                    ) : null}
                                    <span className="ms-auto text-xs text-muted-foreground">
                                        {formatDate(review.created_at, activeLocale)}
                                    </span>
                                </div>
                                {review.title ? <p className="text-sm font-bold text-foreground">{review.title}</p> : null}
                                <p className="text-sm leading-7 whitespace-pre-line text-foreground">{review.body}</p>
                                {(review.pros ?? []).length > 0 || (review.cons ?? []).length > 0 ? (
                                    <div className="grid gap-2 text-sm sm:grid-cols-2">
                                        {(review.pros ?? []).length > 0 ? (
                                            <ul aria-label={tr("pros")} className="space-y-1">
                                                {(review.pros ?? []).map((pro) => (
                                                    <li key={pro} className="flex items-start gap-1.5 text-foreground">
                                                        <CirclePlus
                                                            aria-hidden="true"
                                                            className="mt-1 size-3.5 shrink-0 text-success-ink"
                                                        />
                                                        {pro}
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : null}
                                        {(review.cons ?? []).length > 0 ? (
                                            <ul aria-label={tr("cons")} className="space-y-1">
                                                {(review.cons ?? []).map((con) => (
                                                    <li key={con} className="flex items-start gap-1.5 text-foreground">
                                                        <CircleMinus
                                                            aria-hidden="true"
                                                            className="mt-1 size-3.5 shrink-0 text-danger-ink"
                                                        />
                                                        {con}
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : null}
                                    </div>
                                ) : null}
                                {review.recommended !== null && review.recommended !== undefined ? (
                                    <p
                                        className={
                                            review.recommended
                                                ? "flex items-center gap-1.5 text-xs font-semibold text-success-ink"
                                                : "flex items-center gap-1.5 text-xs font-semibold text-danger-ink"
                                        }
                                    >
                                        {review.recommended ? (
                                            <ThumbsUp aria-hidden="true" className="size-3.5" />
                                        ) : (
                                            <ThumbsDown aria-hidden="true" className="size-3.5" />
                                        )}
                                        {review.recommended ? tr("recommended") : tr("notRecommended")}
                                    </p>
                                ) : null}
                                <ReviewVotes
                                    review={review}
                                    productId={product.id}
                                    signedIn={me !== null}
                                    customerId={me?.customer?.id ? Number(me.customer.id) : null}
                                />
                                {review.reply ? (
                                    <div className="ms-4 rounded-lg border border-border bg-surface p-3 text-sm">
                                        <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-accent-ink">
                                            <MessageSquareReply aria-hidden="true" className="size-3.5" />
                                            {tr("shopReply")}
                                        </p>
                                        <p className="leading-7 whitespace-pre-line text-foreground">{review.reply.body}</p>
                                    </div>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                </div>
                <div className="lg:border-s lg:border-border lg:ps-8">
                    {product.reviews_allowed ? (
                        <ReviewForm
                            productId={product.id}
                            defaultName={
                                [me?.customer?.first_name, me?.customer?.last_name].filter(Boolean).join(" ") || undefined
                            }
                        />
                    ) : (
                        <p className="text-muted-foreground">{tr("disabled")}</p>
                    )}
                </div>
            </section>

            <RecordView productId={product.id} signedIn={me !== null} />
            <RecentlyViewedSection excludeId={product.id} />

            <ProductRail
                title={t("related")}
                products={relatedProducts}
                href={
                    firstCategory ? routes.category.generate({ slug: firstCategory.slug ?? String(firstCategory.id) }) : undefined
                }
            />
            <div className="h-20 md:hidden" aria-hidden="true" />
        </article>
    );
}
