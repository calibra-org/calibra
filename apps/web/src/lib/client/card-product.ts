import type { StorefrontSchemas } from "@raayti/sdk";

type Product = StorefrontSchemas["schemas"]["Product"];
type ProductDeal = StorefrontSchemas["schemas"]["ProductDeal"];

/** The deal fields a card shows: the countdown target and the sold bar. */
export type CardDeal = Pick<ProductDeal, "ends_at" | "quantity_cap" | "sold_percent" | "remaining" | "per_order_limit">;

/**
 * The slice of a catalog product every product card renders. A full `Product` satisfies it, and
 * `GET /api/products` trims to exactly this, so client-loaded pages carry no unused bytes.
 * `rating_average` / `review_count` are optional until every API serves them (gap G1).
 */
export type CardProduct = Pick<
    Product,
    | "id"
    | "type"
    | "name"
    | "slug"
    | "featured"
    | "featured_image_url"
    | "featured_image"
    | "regular_price"
    | "effective_price"
    | "on_sale"
    | "sale_ends_at"
    | "stock_status"
    | "is_sample"
> & {
    /** The live deal's countdown + allocation (trimmed `ProductDeal`), `null` when none is live. */
    deal?: CardDeal | null;
    rating_average?: number | null;
    review_count?: number | null;
};

/** Trim a product to its card fields (rating fields only when the API sent them). Pure. */
export function toCardProduct(product: Product & { rating_average?: number | null; review_count?: number | null }): CardProduct {
    const card: CardProduct = {
        id: product.id,
        type: product.type,
        name: product.name ?? null,
        slug: product.slug ?? null,
        featured: product.featured,
        featured_image_url: product.featured_image_url ?? null,
        featured_image: product.featured_image
            ? { url: product.featured_image.url, width: product.featured_image.width, height: product.featured_image.height }
            : null,
        regular_price: product.regular_price ?? null,
        effective_price: product.effective_price ?? null,
        on_sale: product.on_sale,
        sale_ends_at: product.sale_ends_at ?? null,
        stock_status: product.stock_status ?? null,
        deal: product.deal
            ? {
                  ends_at: product.deal.ends_at,
                  quantity_cap: product.deal.quantity_cap,
                  sold_percent: product.deal.sold_percent,
                  remaining: product.deal.remaining,
                  per_order_limit: product.deal.per_order_limit,
              }
            : null,
    };
    if (product.is_sample) card.is_sample = true;
    if (product.rating_average !== undefined) card.rating_average = product.rating_average;
    if (product.review_count !== undefined) card.review_count = product.review_count;
    return card;
}

/** The rating to show on a card, or `null` when there are no reviews (or the API sends none yet). */
export function cardRating(
    product: Pick<CardProduct, "rating_average" | "review_count">,
): { average: number; count: number } | null {
    const average = product.rating_average;
    const count = product.review_count ?? 0;
    if (average === null || average === undefined || !Number.isFinite(average) || count <= 0) return null;
    return { average: Math.round(average * 10) / 10, count };
}
