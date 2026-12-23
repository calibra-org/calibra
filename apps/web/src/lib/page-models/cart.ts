import "server-only";
import { rankRelated } from "#/lib/cart";
import { type Cart, getProduct, getRecentlyViewed, type Product, productRail } from "#/lib/data";
import { orderByIds, rankCartComplements } from "#/lib/recs/lists";

/** How many cart products the "complete your cart" rail reads related products from. */
const RELATED_SOURCES = 3;

/** The rails under the cart, template-agnostic. Every list may be empty (the rail then hides). */
export interface CartSuggestions {
    /**
     * "Complete your cart" (W12, `docs/recommendations-reference.md`): complements of the cart's
     * lines (merchant cross-sells, then co-purchases, then co-carts), cheaper add-ons boosted, at most
     * 6, hidden below 2. A product payload from before the recommendation lists falls back to the old
     * merge of the lines' related products.
     */
    complete: Product[];
    /** Popular products — the empty cart's way back into the shop. */
    popular: Product[];
    /** The signed-in shopper's recently viewed products, cart products excluded (guests: `[]`). */
    recent: Product[];
}

/** How many best sellers an empty cart suggests. */
export const POPULAR_LIMIT = 16;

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
    const complete = details.some((detail) => detail?.recs)
        ? await cartComplements(cart, details)
        : await legacyRelated(details, inCart);
    const popular =
        complete.length === 0
            ? (await productRail({ sort: "popularity", limit: POPULAR_LIMIT })).filter((product) => !inCart.has(product.id))
            : [];
    const recent = recentRows.map((row) => row.product).filter((product) => !inCart.has(product.id));
    return { complete, popular, recent };
}

type Detail = Awaited<ReturnType<typeof getProduct>>;

/** W12: the lines' goes-with lists ranked together, read as cards through the catalog. */
async function cartComplements(cart: Cart | null, details: Detail[]): Promise<Product[]> {
    const inCart = new Set((cart?.items ?? []).map((line) => line.product_id));
    const lines = details.flatMap((detail) => {
        if (!detail?.recs?.goes_with) return [];
        const line = cart?.items.find((item) => item.product_id === detail.id);
        return [{ price: Number(line?.price ?? detail.effective_price ?? 0), complements: detail.recs.goes_with.ids }];
    });
    const candidates = [...new Set(lines.flatMap((line) => line.complements))].filter((id) => !inCart.has(id));
    if (candidates.length === 0) return [];
    const cards = await productRail({ include: candidates.join(","), limit: candidates.length });
    const byId = new Map(cards.map((product) => [product.id, product]));
    const ids = rankCartComplements(lines, inCart, (id) => {
        const product = byId.get(id);
        return product ? Number(product.effective_price ?? 0) : undefined;
    });
    return orderByIds(cards, ids);
}

/** The old rail: the related products of the first cart lines, merged in order. */
async function legacyRelated(details: Detail[], inCart: ReadonlySet<number>): Promise<Product[]> {
    const ids = rankRelated(
        details.map((detail) => detail?.related_product_ids ?? []),
        inCart,
        16,
    );
    const related = ids.length > 0 ? await productRail({ include: ids.join(","), limit: ids.length }) : [];
    return orderByIds(
        related.filter((product) => !inCart.has(product.id)),
        ids,
    );
}
