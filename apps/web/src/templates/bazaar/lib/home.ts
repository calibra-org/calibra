import { pickCategoryImage } from "#/lib/category-image";
import { type CardProduct, cardRating } from "#/lib/client/card-product";
import { productImageSrc } from "#/lib/product-image";

import type { CategoryNode } from "./category-tree";
import { hasLiveDeal, isSoldOut, saleDiscount } from "./product";

/**
 * Pure composition rules for the bazaar home: which products feed the hero, how deals are ordered,
 * how the top categories split into offer grids and rails, and what the generated promo banners
 * say. Everything reads the API's own fields — prices are never computed here, and "on sale" is the
 * API's `on_sale`.
 */

/** A category with the products loaded for it (one `GET /products?category=…` per top category). */
export interface CategoryProducts {
    node: CategoryNode;
    products: CardProduct[];
}

/**
 * Hero slide products: the featured ones first, topped up from `fallback` (newest), de-duplicated,
 * only products with an image and a price, at most `max`.
 */
export function pickHeroProducts(featured: readonly CardProduct[], fallback: readonly CardProduct[], max = 4): CardProduct[] {
    const seen = new Set<number>();
    const out: CardProduct[] = [];
    for (const product of [...featured, ...fallback]) {
        if (out.length >= max) break;
        if (seen.has(product.id) || !productImageSrc(product) || isSoldOut(product)) continue;
        if (product.effective_price === null || product.effective_price === undefined) continue;
        seen.add(product.id);
        out.push(product);
    }
    return out;
}

/**
 * The deals rail order: only products on sale now; live deals with a known end come first, the one
 * ending soonest leading, then open-ended sales in their original order.
 */
export function orderDeals<T extends Pick<CardProduct, "on_sale" | "sale_ends_at">>(products: readonly T[], now: number): T[] {
    const live = products.filter((product) => product.on_sale);
    const timed = live
        .filter((product) => hasLiveDeal(product, now))
        .sort((a, b) => Date.parse(a.sale_ends_at!) - Date.parse(b.sale_ends_at!));
    const open = live.filter((product) => !hasLiveDeal(product, now));
    return [...timed, ...open];
}

/** A stable re-order with on-sale products first (offer grids lead with real offers). */
export function onSaleFirst<T extends Pick<CardProduct, "on_sale">>(products: readonly T[]): T[] {
    return [...products.filter((p) => p.on_sale), ...products.filter((p) => !p.on_sale)];
}

/** The biggest real discount in a list (whole percent), or `null` when nothing is on sale. */
export function bestDiscount(
    products: readonly Pick<CardProduct, "on_sale" | "regular_price" | "effective_price">[],
): number | null {
    let best: number | null = null;
    for (const product of products) {
        const percent = saleDiscount(product);
        if (percent !== null && (best === null || percent > best)) best = percent;
    }
    return best;
}

/** Persian/Arabic letters: text written in the shop's Persian voice. */
const ARABIC_SCRIPT = /[\u0600-\u06FF]/;

/**
 * The hero's headline text: the shop tagline when it reads in the page's language, else `null` (the
 * hero then shows its own localized headline). Taglines have no translations yet, so a Persian
 * tagline never heads the English page above English copy.
 */
export function heroTagline(tagline: string | null | undefined, locale: string): string | null {
    const text = tagline?.trim();
    if (!text) return null;
    if (locale !== "fa" && ARABIC_SCRIPT.test(text)) return null;
    return text;
}

/**
 * The image a category tile shows: the category's own image when the API sends one, else a photo
 * from that category's products (`pickCategoryImage()`: one named like the category first, avoiding
 * photos in `used`), else `null` (an icon tile).
 */
export function categoryTileImage(
    node: Pick<CategoryNode, "image" | "name">,
    products: readonly CardProduct[],
    used?: Set<string>,
): string | null {
    if (node.image) return node.image;
    return pickCategoryImage(node.name, products, used);
}

/**
 * Split the loaded top categories into the home's two category blocks without repeating a
 * product: up to `grids` "top offers in ‹category›" 2×2 grids (categories with at least 4 products,
 * on-sale first), and up to `rails` category rails from the categories not used by a grid (or,
 * when the shop has too few categories, from the grid categories' remaining products). Rails carry
 * at most `railSize` cards: the home is long, and every card is HTML + payload on the first load.
 */
export function planCategorySections(
    lists: readonly CategoryProducts[],
    options: { grids?: number; rails?: number; gridSize?: number; minRail?: number; railSize?: number } = {},
): { grids: CategoryProducts[]; rails: CategoryProducts[] } {
    const { grids: gridCount = 4, rails: railCount = 3, gridSize = 4, minRail = 4, railSize = 8 } = options;
    const grids: CategoryProducts[] = [];
    const used = new Set<number>();
    for (const list of lists) {
        if (grids.length >= gridCount) break;
        if (list.products.length < gridSize) continue;
        grids.push({ node: list.node, products: onSaleFirst(list.products).slice(0, gridSize) });
        used.add(list.node.id);
    }
    const rails: CategoryProducts[] = [];
    for (const list of lists) {
        if (rails.length >= railCount) break;
        if (used.has(list.node.id) || list.products.length < minRail) continue;
        rails.push({ node: list.node, products: list.products.slice(0, railSize) });
    }
    for (const grid of grids) {
        if (rails.length >= railCount) break;
        const shown = new Set(grid.products.map((p) => p.id));
        const source = lists.find((list) => list.node.id === grid.node.id)!;
        const rest = source.products.filter((p) => !shown.has(p.id));
        if (rest.length >= minRail) rails.push({ node: grid.node, products: rest.slice(0, railSize) });
    }
    return { grids, rails };
}

/** Products that have reviews, best rated first (ties: more reviews), or `[]` below `min` rated products. */
export function topRated<T extends Pick<CardProduct, "rating_average" | "review_count">>(products: readonly T[], min = 4): T[] {
    const rated = products
        .map((product) => ({ product, rating: cardRating(product) }))
        .filter((row): row is { product: T; rating: { average: number; count: number } } => row.rating !== null)
        .sort((a, b) => b.rating.average - a.rating.average || b.rating.count - a.rating.count)
        .map((row) => row.product);
    return rated.length >= min ? rated : [];
}

/** One generated promo banner (the API has no merchandising yet, gap G7). */
export interface PromoBanner {
    /** `discount`: "up to N% off ‹category›"; `explore`: "discover ‹category›". */
    kind: "discount" | "explore";
    category: Pick<CategoryNode, "id" | "name" | "href">;
    /** The biggest live discount in the category (for `discount`). */
    percent: number | null;
    /** Up to two product images to compose on the banner. */
    images: string[];
    /** Where the banner goes: the category's on-sale listing, or the category page. */
    href: string;
}

/**
 * Promo banners from real data: one per category, discount banners (biggest discount first) before
 * explore banners, at most `max`. A category needs at least one product image to get a banner.
 */
export function buildPromoBanners(lists: readonly CategoryProducts[], max = 4): PromoBanner[] {
    const banners: PromoBanner[] = lists
        .map((list): PromoBanner | null => {
            const percent = bestDiscount(list.products);
            const imageSource = percent !== null ? onSaleFirst(list.products) : list.products;
            const images = imageSource
                .map((p) => productImageSrc(p))
                .filter((src): src is string => typeof src === "string" && src !== "")
                .slice(0, 2);
            if (images.length === 0) return null;
            const category = { id: list.node.id, name: list.node.name, href: list.node.href };
            return percent !== null
                ? { kind: "discount", category, percent, images, href: `/products?category=${list.node.id}&on_sale=1` }
                : { kind: "explore", category, percent: null, images, href: list.node.href };
        })
        .filter((banner): banner is PromoBanner => banner !== null);
    const discount = banners.filter((b) => b.kind === "discount").sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0));
    const explore = banners.filter((b) => b.kind === "explore");
    return [...discount, ...explore].slice(0, max);
}
