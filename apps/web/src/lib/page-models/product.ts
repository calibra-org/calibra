import "server-only";
import { getLocale, getTranslations } from "next-intl/server";

import {
    getActiveAlertsFor,
    getAttributesWithTerms,
    getCategories,
    getMe,
    getPublicReviews,
    getShopProfile,
    getProduct,
    getReviews,
    getVariationImages,
    type Product,
    type ProductDetail,
    productRail,
    type Review,
} from "#/lib/data";
import { formatNumber } from "#/lib/format";
import type { AlertType } from "#/lib/product-alerts";
import { deepestCategory, groupSpecRows, type ReviewStats, reviewStats, type SpecRow } from "#/lib/product-detail";
import { productImageSrc } from "#/lib/product-image";
import { orderByIds } from "#/lib/recs/lists";
import { encodedHref, routes } from "#/lib/routes";
import { htmlToText, sanitizeHtml } from "#/lib/sanitize-html";
import { type AttributeLinkLike, type PricedVariation, variationAxes } from "#/lib/variations";

/** One choosable value of a variant axis. */
export interface VariantTerm {
    id: number;
    label: string;
    /** `#rrggbb` for `color_swatch` axes, otherwise `null`. */
    color: string | null;
}

/** A variant axis (colour, storage…) in the shop's order, with its terms resolved to labels. */
export interface VariantAxis extends AttributeLinkLike {
    name: string;
    /** `color_swatch`, `button`, `dropdown`, … as the operator set it. */
    displayType: string;
    terms: VariantTerm[];
}

/** A variation with its own image (the detail payload omits it; `getVariationImages` adds it). */
export interface PurchaseVariation extends PricedVariation {
    imageMediaId: number | null;
}

/**
 * A gallery image: `url` for the stage, `full` for the zoom, `thumb` for the strip. All three are
 * the full-size original because `next/image` resizes per slot; a pre-shrunk API variant would be
 * upscaled and blur.
 */
export interface GalleryImage {
    mediaId: number;
    url: string;
    full: string;
    thumb: string;
    alt: string;
}

/** A breadcrumb step through the category tree (root first). */
export interface CategoryCrumb {
    id: number;
    name: string;
    href: string;
}

export interface SpecGroup {
    title: string | null;
    rows: SpecRow[];
}

/** Everything a product page renders, template-agnostic. */
export interface ProductPageModel {
    product: ProductDetail;
    /** Root → deepest linked category. */
    categoryTrail: CategoryCrumb[];
    reviews: Review[];
    stats: ReviewStats;
    axes: VariantAxis[];
    variations: PurchaseVariation[];
    gallery: GalleryImage[];
    specGroups: SpecGroup[];
    specCount: number;
    /** Operator HTML through the allowlist sanitizer (empty string when there is none). */
    descriptionHtml: string;
    /** Plain-text short description (used when there are no key features). */
    summary: string;
    /**
     * W1 "Similar items" (`docs/recommendations-reference.md`): the payload's similar list, else the same
     * category by popularity. A payload without `recs` keeps the old rail (cross-sells / upsells, else
     * the category's best sellers).
     */
    related: Product[];
    /** Which honest title the W1 rail takes: its own list, the category fallback, or the merchant's old picks. */
    relatedSource: "similar" | "fallback" | "picks";
    /** W2 "Shoppers who viewed this also viewed": gated co-views only (empty below 4: the rail hides or shows W1). */
    alsoViewed: Product[];
    /** W3 "Goes well with this": cross-sells, then co-buy, then co-cart (never padded). */
    goesWith: Product[];
    /** The goes-with items that came from co-purchases (the "Frequently bought together" title). */
    goesWithCoBuy: number[];
    /** More from the first brand (this product excluded). */
    moreFromBrand: Product[];
    /** Low-stock count to show as urgency ("only N left"), or `null`. */
    lowStockCount: number | null;
    jsonLd: Record<string, unknown>;
}

/**
 * Resolve a product reference from the URL (a localized slug or a numeric id). `redirectTo` is set
 * when the visitor should land on the canonical slug instead (an id, or another locale's slug).
 */
export async function resolveProduct(ref: string): Promise<{ product: ProductDetail; redirectTo: string | null } | null> {
    const product = await getProduct(ref);
    if (!product) return null;
    const redirectTo = product.slug && ref !== product.slug ? encodedHref(routes.product.generate({ slug: product.slug })) : null;
    return { product, redirectTo };
}

/** Gallery entries from the detail payload, in the operator's order. */
export function galleryImages(product: ProductDetail): GalleryImage[] {
    return (product.images ?? [])
        .slice()
        .sort((a, b) => a.position - b.position)
        .filter((img) => img.url)
        .map((img) => ({
            mediaId: img.media_id,
            url: img.url!,
            full: img.url!,
            thumb: img.url!,
            alt: img.alt ?? "",
        }));
}

/** The shopper looking at the page (PERSONAL: never part of the public product model). */
export interface ProductViewer {
    signedIn: boolean;
    email: string | null;
    name: string | null;
    customerId: number | null;
    /** Their live stock / price alerts on this product. */
    activeAlerts: { type: AlertType; variation_id: number | null }[];
    /** Their votes on this product's reviews (review id → 1 / -1), when asked for. */
    myVotes: Record<number, 1 | -1>;
}

/**
 * PERSONAL: who is looking at the product page and which alerts they already set on it. Kept out of
 * {@link loadProductPage} so the public model can be cached per shop; a guest costs no API call.
 * `votes: true` also reads the shopper's own review votes (the bazaar page renders the shared guest
 * review list, so their votes come from here).
 */
export async function loadProductViewer(productId: number, options: { votes?: boolean } = {}): Promise<ProductViewer> {
    const me = await getMe();
    const [activeAlerts, reviews] = me
        ? await Promise.all([getActiveAlertsFor(productId), options.votes ? getReviews(productId) : Promise.resolve([])])
        : [[], []];
    const myVotes: Record<number, 1 | -1> = {};
    for (const review of reviews) if (review.my_vote === 1 || review.my_vote === -1) myVotes[review.id] = review.my_vote;
    return {
        myVotes,
        signedIn: me !== null,
        customerId: me?.customer?.id ? Number(me.customer.id) : null,
        email: me?.user.email ?? null,
        name: [me?.customer?.first_name, me?.customer?.last_name].filter(Boolean).join(" ") || null,
        activeAlerts: activeAlerts.map((alert) => ({ type: alert.type, variation_id: alert.variation_id ?? null })),
    };
}

/**
 * Load the product page around a resolved product: reviews, attribute names, variation images,
 * the category trail, related and same-brand rails — in parallel (the related rail waits only for
 * the category list when the product names no related products of its own). PUBLIC data only: the
 * viewer is {@link loadProductViewer}. Specification rows merge visible attributes, custom
 * attributes (grouped) and the physical facts, labelled from the shared `product` namespace.
 */
export async function loadProductPage(
    product: ProductDetail,
    options: { reviews?: "viewer" | "public" } = {},
): Promise<ProductPageModel> {
    const categoriesPromise = getCategories();
    const recs = product.recs;
    const listOf = (ids: readonly number[]): Promise<Product[]> =>
        ids.length > 0
            ? productRail({ include: ids.join(","), limit: ids.length }).then((rows) => orderByIds(rows, ids))
            : Promise.resolve([]);
    /** A payload from before the recommendation lists keeps the old rail (cross-sells / upsells, else best sellers). */
    const legacyIds = recs ? [] : (product.related_product_ids ?? []);
    const relatedIds = recs ? (recs.similar?.ids ?? []) : legacyIds;
    const brand = product.brands?.[0];
    const relatedPromise: Promise<Product[]> =
        recs || legacyIds.length > 0
            ? listOf(relatedIds)
            : categoriesPromise.then((all) => {
                  const linked = deepestCategory(product.categories ?? [], all);
                  return linked ? productRail({ category: String(linked.id), limit: 13, sort: "popularity" }) : [];
              });
    const relatedSource: ProductPageModel["relatedSource"] = !recs
        ? legacyIds.length > 0
            ? "picks"
            : "fallback"
        : recs.similar?.source === "list"
          ? "similar"
          : "fallback";
    const alsoViewedIds = recs?.also_viewed?.kind === "also_viewed" ? recs.also_viewed.ids : [];
    const goesWithIds = recs?.goes_with?.ids ?? [];
    const goesWithCoBuy = (recs?.goes_with?.ids ?? []).filter((_, index) => recs?.goes_with?.sources[index] === "co_buy");
    const [t, locale, tenant, allCategories, reviews, attributes, variationImages, related, brandRail, alsoViewed, goesWith] =
        await Promise.all([
            getTranslations("product"),
            getLocale(),
            getShopProfile(),
            categoriesPromise,
            options.reviews === "public" ? getPublicReviews(product.id) : getReviews(product.id),
            getAttributesWithTerms(),
            product.type === "variable" ? getVariationImages(product.id) : Promise.resolve({} as Record<number, number | null>),
            relatedPromise,
            brand
                ? productRail({ brand: brand.slug ?? String(brand.id), limit: 13, sort: "popularity" })
                : Promise.resolve([] as Product[]),
            listOf(alsoViewedIds),
            listOf(goesWithIds),
        ]);
    const linkedCategory = deepestCategory(product.categories ?? [], allCategories);

    const attribute = (id: number) => attributes.find((a) => a.attribute.id === id);
    const term = (attributeId: number, termId: number) => attribute(attributeId)?.terms.find((x) => x.id === termId);
    const links = product.attribute_links ?? [];

    const axes: VariantAxis[] =
        product.type === "variable"
            ? variationAxes(links).map((link) => {
                  const full = links.find((l) => l.attribute_id === link.attribute_id)!;
                  return {
                      ...link,
                      name: attribute(link.attribute_id)?.attribute.name ?? "",
                      displayType: full.display_type ?? "button",
                      terms: link.term_ids.map((id) => ({
                          id,
                          label: term(link.attribute_id, id)?.name ?? String(id),
                          color: full.display_type === "color_swatch" ? (term(link.attribute_id, id)?.color_hex ?? null) : null,
                      })),
                  };
              })
            : [];

    const variations: PurchaseVariation[] = (product.variations ?? []).map((v) => ({
        ...v,
        imageMediaId: variationImages[v.id] ?? null,
    }));

    const specRows: SpecRow[] = [
        ...links
            .filter((l) => l.visible)
            .map((l) => ({
                label: attribute(l.attribute_id)?.attribute.name ?? "",
                value: l.term_ids.map((id) => term(l.attribute_id, id)?.name ?? "").join("، "),
            })),
        ...(product.custom_attributes ?? [])
            .filter((c) => c.visible)
            .map((c) => ({ label: c.name, value: c.values.join("، "), group: c.group_name ?? null })),
        ...(product.brands?.length ? [{ label: t("brand"), value: product.brands.map((b) => b.name).join("، ") }] : []),
        ...(product.sku ? [{ label: t("sku"), value: product.sku }] : []),
        ...(product.weight_grams
            ? [{ label: t("weight"), value: t("weightValue", { grams: formatNumber(product.weight_grams, locale) }) }]
            : []),
        ...(product.length_mm && product.width_mm && product.height_mm
            ? [
                  {
                      label: t("dimensions"),
                      value: t("dimensionsValue", {
                          l: formatNumber(product.length_mm, locale),
                          w: formatNumber(product.width_mm, locale),
                          h: formatNumber(product.height_mm, locale),
                      }),
                  },
              ]
            : []),
    ].filter((row) => row.label && row.value);

    const categoryTrail: CategoryCrumb[] = [];
    if (linkedCategory) {
        const seen = new Set<number>();
        let cursor = allCategories.find((c) => c.id === linkedCategory.id);
        while (cursor && !seen.has(cursor.id)) {
            seen.add(cursor.id);
            categoryTrail.unshift({
                id: cursor.id,
                name: cursor.name ?? "",
                href: routes.category.generate({ slug: cursor.slug ?? String(cursor.id) }),
            });
            const parentId = cursor.parent_id;
            cursor = parentId ? allCategories.find((c) => c.id === parentId) : undefined;
        }
    }

    const stats = reviewStats(reviews);
    /** The API's public "only N left" count (exact stock is never public); `null` hides the urgency line. */
    const lowStockCount = product.low_stock_remaining ?? null;
    const image = product.images?.[0]?.url ?? productImageSrc(product);
    const jsonLd = {
        "@context": "https://schema.org",
        "@type": "Product",
        name: product.name,
        sku: product.sku ?? undefined,
        image: image ? [image] : undefined,
        description: htmlToText(product.short_description || product.description).slice(0, 500) || undefined,
        brand: brand?.name ? { "@type": "Brand", name: brand.name } : undefined,
        offers: {
            "@type": "Offer",
            price: product.effective_price ?? undefined,
            priceCurrency: "IRR",
            availability:
                product.stock_status === "out_of_stock" ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
            seller: { "@type": "Organization", name: tenant.branding.name },
        },
        aggregateRating:
            stats.average !== null
                ? { "@type": "AggregateRating", ratingValue: stats.average.toFixed(1), reviewCount: stats.count }
                : undefined,
    };

    return {
        product,
        categoryTrail,
        reviews,
        stats,
        axes,
        variations,
        gallery: galleryImages(product),
        specGroups: groupSpecRows(specRows, t("otherSpecs")),
        specCount: specRows.length,
        descriptionHtml: sanitizeHtml(product.description),
        summary: htmlToText(product.short_description),
        related: related.filter((p) => p.id !== product.id).slice(0, 12),
        relatedSource,
        alsoViewed: alsoViewed.filter((p) => p.id !== product.id).slice(0, 12),
        goesWith: goesWith.filter((p) => p.id !== product.id).slice(0, 8),
        goesWithCoBuy,
        moreFromBrand: brandRail.filter((p) => p.id !== product.id && !relatedIds.includes(p.id)).slice(0, 12),
        lowStockCount,
        jsonLd,
    };
}
