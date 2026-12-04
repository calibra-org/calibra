/**
 * Pure helpers for the public recommendation lists (`docs/recommendations.md` §3.4 W1–W3, W12): the
 * product page's lists arrive as ids in the product detail payload (`recs`), the cards are read
 * through the catalog, and these helpers put them back in the list's order, choose the honest title
 * and rank the cart's complements. No React, no data access.
 */

/** Products in the order of `ids` (a list read through the catalog comes back in its own order). */
export function orderByIds<T extends { id: number }>(products: readonly T[], ids: readonly number[]): T[] {
    const byId = new Map(products.map((product) => [product.id, product]));
    const out: T[] = [];
    for (const id of ids) {
        const product = byId.get(id);
        if (product && !out.includes(product)) out.push(product);
    }
    return out;
}

/** "Frequently bought together" needs at least this many shown items from co-purchases (§3.4 W3). */
export const BOUGHT_TOGETHER_MIN = 2;

/**
 * Whether the goes-with rail may say "Frequently bought together": at least 2 of the items it shows
 * came from co-purchases (a co-buy pair already needs 2 distinct buyers). Otherwise "Goes well with this".
 */
export function isBoughtTogether(shownIds: readonly number[], coBuy: ReadonlySet<number>): boolean {
    return shownIds.filter((id) => coBuy.has(id)).length >= BOUGHT_TOGETHER_MIN;
}

/** Complete your cart shows at most this many items and hides below 2 (§4.8, cart). */
export const CART_COMPLEMENTS_MAX = 6;
export const CART_COMPLEMENTS_MIN = 2;
/** A complement priced at most this share of the cart's highest line gets the add-on bonus. */
export const CHEAP_ADD_ON_SHARE = 0.5;

export interface CartComplementLine {
    /** The line's own price (minor units). */
    price: number;
    /** Its goes-with list (merchant cross-sells, then co-buy, then co-cart), best first. */
    complements: readonly number[];
}

/**
 * W12 (§4.8): `score(j) = Σ_lines complement(l, j) · (1 + 0.3 · [price_j ≤ 0.5 · highest line price])`,
 * with `complement(l, j) = 1 − (r − 1) / 30` for j at rank r of line l's list. Items in the cart are
 * left out; at most {@link CART_COMPLEMENTS_MAX}, and nothing below {@link CART_COMPLEMENTS_MIN}.
 * `priceOf` returns a candidate's price, or `undefined` when it cannot be shown.
 */
export function rankCartComplements(
    lines: readonly CartComplementLine[],
    inCart: ReadonlySet<number>,
    priceOf: (id: number) => number | undefined,
): number[] {
    const top = Math.max(0, ...lines.map((line) => line.price));
    const scores = new Map<number, number>();
    for (const line of lines) {
        line.complements.forEach((id, index) => {
            if (inCart.has(id)) return;
            const price = priceOf(id);
            if (price === undefined) return;
            const rank = Math.max(0, 1 - index / 30);
            const bonus = top > 0 && price <= CHEAP_ADD_ON_SHARE * top ? 1.3 : 1;
            scores.set(id, (scores.get(id) ?? 0) + rank * bonus);
        });
    }
    const ranked = [...scores]
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .slice(0, CART_COMPLEMENTS_MAX)
        .map(([id]) => id);
    return ranked.length >= CART_COMPLEMENTS_MIN ? ranked : [];
}
