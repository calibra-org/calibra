import type { CardProduct } from "#/lib/client/card-product";
import { discountPercent } from "#/lib/format";
import { routes } from "#/lib/routes";

/**
 * Pure product helpers for bazaar cards and rails. They read the API's own fields only — prices are
 * never computed, and `on_sale` (the API's resolved sale window) is the single source of "on sale":
 * `sale_price` alone is never trusted, because it can outlive the window.
 */

/** The product page path: the localized slug, falling back to the numeric id (which redirects). */
export function productHref(product: Pick<CardProduct, "id" | "slug">): string {
    return routes.product.generate({ slug: product.slug || product.id });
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

/** The model word of a catalog name («… سامسونگ مدل Galaxy A56 …»). */
const MODEL_MARK = /\s(?:مدل|model)\s/i;

/** Where a model name turns into its spec tail: SIM, capacity, «با …», a dash, a comma, a bundle. */
const SPEC_TAIL = /\s(?:دو|تک)\s?سیم|\sظرفیت\s|\sبا\s|\s[-–]\s|[،,]|\s\+\s|\sبه همراه\s|\sبه طول\s/;

/**
 * A long marketplace name split for a narrow row: `kind` is what comes before «مدل» (the product
 * type and brand, «گوشی موبایل سامسونگ») and `model` the model name without its spec tail («Galaxy
 * A56»). A name without «مدل», or one whose model would come out empty, is all `model` and `kind`
 * is `null`; the full name stays the caller's title.
 */
export function splitProductName(name: string): { kind: string | null; model: string } {
    const full = name.trim();
    const match = MODEL_MARK.exec(full);
    const head = match ? full.slice(0, match.index).trim() : "";
    let model = match ? full.slice(match.index + match[0].length) : full;
    const cut = model.search(SPEC_TAIL);
    if (cut > 0) model = model.slice(0, cut);
    model = model.trim();
    if (model.length < 2) return { kind: null, model: full };
    return { kind: head.length > 0 ? head : null, model };
}
