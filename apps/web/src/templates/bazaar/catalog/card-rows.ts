import { type CardProduct, cardRating } from "#/lib/client/card-product";
import { offerEndsAt } from "#/lib/client/countdown";

import { isSoldOut } from "../lib/product";

/** The rows only some product cards carry; the tallest card of a grid row or a rail sets its height. */
export interface CardRows {
    rating: boolean;
    countdown: boolean;
    /** A capped deal's "72% sold" meter. */
    sold: boolean;
}

/** What most products look like, for a list nothing is known about yet. */
export const TYPICAL_CARD: CardRows = { rating: true, countdown: false, sold: false };

/** Which optional rows `ProductCard` draws for a product (its own rules). */
export function cardRows(
    product: Pick<CardProduct, "rating_average" | "review_count" | "on_sale" | "sale_ends_at" | "deal" | "stock_status">,
): CardRows {
    return {
        rating: cardRating(product) !== null,
        countdown: product.on_sale && Boolean(offerEndsAt(product)),
        sold: (product.deal?.sold_percent ?? null) !== null && !isSoldOut(product),
    };
}
