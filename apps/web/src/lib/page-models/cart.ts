import "server-only";
import { rankRelated } from "#/lib/cart";
import { type Cart, getProduct, getRecentlyViewed, type Product, productRail } from "#/lib/data";

/** How many cart products the "complete your cart" rail reads related products from. */
const RELATED_SOURCES = 3;

/** The rails under the cart, template-agnostic. Every list may be empty (the rail then hides). */
export interface CartSuggestions {
    /** Related products of what is in the cart (deduped, cart products excluded). */
    complete: Product[];
    /** Popular products — the empty cart's way back into the shop. */
    popular: Product[];
    /** The signed-in shopper's recently viewed products, cart products excluded (guests: `[]`). */
    recent: Product[];
}

/**
 * Load the cart page's rails: "complete your cart" from the related products of the first few
 * cart products (one detail read each, in parallel), popular picks when the cart is empty (or has
 * nothing related), and the recently viewed list. Failures degrade to empty rails.
 */
export async function loadCartSuggestions(cart: Cart | null): Promise<CartSuggestions> {
    const inCart = new Set((cart?.items ?? []).map((line) => line.product_id));
    const sources = [...inCart].slice(0, RELATED_SOURCES);
    const [details, recentRows] = await Promise.all([
        Promise.all(sources.map((id) => getProduct(String(id)).catch(() => null))),
        getRecentlyViewed(16),
    ]);
    const ids = rankRelated(
        details.map((detail) => detail?.related_product_ids ?? []),
        inCart,
        16,
    );
    const related = ids.length > 0 ? await productRail({ include: ids.join(","), limit: ids.length }) : [];
    const position = new Map(ids.map((id, index) => [id, index]));
    const complete = related
        .filter((product) => !inCart.has(product.id))
        .sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
    const popular =
        complete.length === 0
            ? (await productRail({ sort: "popularity", limit: 16 })).filter((product) => !inCart.has(product.id))
            : [];
    const recent = recentRows.map((row) => row.product).filter((product) => !inCart.has(product.id));
    return { complete, popular, recent };
}
