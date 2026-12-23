import type { StorefrontSchemas } from "@raayti/sdk";
import type { Metadata } from "next";

import { htmlToText } from "#/lib/sanitize-html";

type ProductDetail = StorefrontSchemas["schemas"]["ProductDetail"];

/** The product fields the search-engine rules read. */
export type SeoProduct = Pick<
    ProductDetail,
    "name" | "sku" | "short_description" | "description" | "brands" | "effective_price" | "stock_status" | "is_sample"
>;

/**
 * A new shop's untouched sample product stays out of search engines (its links may still be
 * followed); every other product takes the site's default.
 */
export function productRobots(product: Pick<SeoProduct, "is_sample">): Metadata["robots"] {
    return product.is_sample ? { index: false, follow: true } : undefined;
}

/**
 * The product page's `Product` structured data, or `null` for a sample: it is not for sale, so no
 * offer may be announced for it.
 */
export function productStructuredData(
    product: SeoProduct,
    context: { image: string | null; shopName: string; rating: { average: number; count: number } | null },
): Record<string, unknown> | null {
    if (product.is_sample) return null;
    const brand = product.brands?.[0]?.name;
    return {
        "@context": "https://schema.org",
        "@type": "Product",
        name: product.name,
        sku: product.sku ?? undefined,
        image: context.image ? [context.image] : undefined,
        description: htmlToText(product.short_description || product.description).slice(0, 500) || undefined,
        brand: brand ? { "@type": "Brand", name: brand } : undefined,
        offers: {
            "@type": "Offer",
            price: product.effective_price ?? undefined,
            priceCurrency: "IRR",
            availability:
                product.stock_status === "out_of_stock" ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
            seller: { "@type": "Organization", name: context.shopName },
        },
        aggregateRating: context.rating
            ? { "@type": "AggregateRating", ratingValue: context.rating.average.toFixed(1), reviewCount: context.rating.count }
            : undefined,
    };
}
