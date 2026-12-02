import type { CardProduct } from "#/lib/client/card-product";
import { discountPercent } from "#/lib/format";
import { pathSegment } from "#/lib/url-segment";

/**
 * Pure product helpers for bazaar cards and rails. They read the API's own fields only — prices are
 * never computed, and `on_sale` (the API's resolved sale window) is the single source of "on sale":
 * `sale_price` alone is never trusted, because it can outlive the window.
 */

/** The product page path: the localized slug, falling back to the numeric id (which redirects). */
export function productHref(product: Pick<CardProduct, "id" | "slug">): string {
    return `/product/${product.slug ? pathSegment(product.slug) : product.id}`;
}

/** Whether a card should show the product as sold out (no price, muted). */
export function isSoldOut(product: Pick<CardProduct, "stock_status">): boolean {
    return product.stock_status === "out_of_stock";
}

/** The discount to badge, or `null` when the product is not really on sale (or the API sent no saving). */
export function saleDiscount(product: Pick<CardProduct, "on_sale" | "regular_price" | "effective_price">): number | null {
    if (!product.on_sale) return null;
    return discountPercent(product.regular_price, product.effective_price);
}

/** Whether a sale countdown belongs on the card: on sale now with a known future end (deal, else sale). */
export function hasLiveDeal(product: Pick<CardProduct, "on_sale" | "sale_ends_at" | "deal">, now: number): boolean {
    const endsAt = product.deal?.ends_at ?? product.sale_ends_at;
    if (!product.on_sale || !endsAt) return false;
    const end = Date.parse(endsAt);
    return Number.isFinite(end) && end > now;
}

/**
 * Whether a card may add straight to the cart (the `+` on mini cards): only a simple, in-stock product
 * with a price. Variable products need a variant choice on the product page.
 */
export function canQuickAdd(product: Pick<CardProduct, "type" | "stock_status" | "effective_price">): boolean {
    return (
        (product.type === "simple" || product.type === "virtual" || product.type === "downloadable") &&
        !isSoldOut(product) &&
        product.effective_price !== null &&
        product.effective_price !== undefined
    );
}

/** Only products the API says are on sale right now (defensive filter for deals rails). */
export function onlyLiveDeals<T extends Pick<CardProduct, "on_sale">>(products: readonly T[]): T[] {
    return products.filter((product) => product.on_sale);
}
