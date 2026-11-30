import "server-only";
import { type CardProduct, toCardProduct } from "#/lib/client/card-product";
import { soonestSaleEnd } from "#/lib/client/countdown";
import {
    getBrands,
    getMe,
    getPlacements,
    getRecentlyViewed,
    listProducts,
    type Product,
    productRail,
    type StorefrontPlacement,
} from "#/lib/data";

import { largeProductImage } from "../lib/banners";
import { type BrandTileData, toBrandTiles } from "../lib/brands";
import type { CategoryNode } from "../lib/category-tree";
import { type CategoryProducts, orderDeals, pickHeroProducts } from "../lib/home";

/**
 * The bazaar home's loaders, split by where they render so the page streams: the above-the-fold
 * part (hero, deals) is awaited by the page, the category blocks and the lower rails are passed on
 * as promises and resolve inside their own `<Suspense>` boundaries. Every call goes through
 * `lib/data.ts`; a failed rail is an empty rail (`productRail`), never a broken page.
 */

/** How many top categories the home loads products for (tiles, offer grids, rails, banners). */
export const HOME_CATEGORY_LIMIT = 8;

/** The featured and newest lists, shared by the hero (above the fold) and the lower rails. */
const FEATURED_RAIL = { featured: true, sort: "featured", limit: 12 } as const;
const NEWEST_RAIL = { sort: "newest", limit: 12 } as const;

/** A hero product: its card fields plus the largest shot the catalog payload offers. */
export type HeroProduct = CardProduct & { image_url: string | null };

function toHeroProduct(product: Product): HeroProduct {
    return { ...toCardProduct(product), image_url: largeProductImage(product) };
}

/** Above the fold: the merchant's placements, the fallback hero's products, the live deals and the catalog size. */
export interface HomeTop {
    /** Every merchandising placement with its live banners (empty when the API has none). */
    placements: StorefrontPlacement[];
    /** The generated hero's products — used only when the shop has no live `home_hero` banners. */
    hero: HeroProduct[];
    deals: CardProduct[];
    dealsEndAt: string | null;
    /** How many products are on sale now (the promo strip), `null` when unknown. */
    dealCount: number | null;
    /** The catalog size (trust strip), `null` when unknown. */
    productCount: number | null;
}

/**
 * The on-sale count: the API's total when every product on the first page really is on sale now,
 * else the live ones counted on that page (the API's `on_sale` filter can include expired windows).
 */
function dealCount(page: { data: unknown[]; meta: { total: number } } | null, live: number): number | null {
    if (!page) return null;
    return page.data.length === live ? page.meta.total : live;
}

export async function loadHomeTop(now: number): Promise<HomeTop> {
    const [featured, newest, deals, catalog, placements] = await Promise.all([
        /** The same queries as the lower rails (`loadHomeRails`), so each is fetched once per render. */
        productRail(FEATURED_RAIL),
        productRail(NEWEST_RAIL),
        listProducts({ on_sale: true, limit: 36 }).catch(() => null),
        listProducts({ limit: 1 }).catch(() => null),
        getPlacements(),
    ]);
    const live = orderDeals(deals?.data ?? [], now);
    return {
        placements,
        hero: pickHeroProducts(featured.map(toHeroProduct), newest.map(toHeroProduct)),
        deals: live.slice(0, 16).map(toCardProduct),
        dealsEndAt: soonestSaleEnd(live, now),
        dealCount: dealCount(deals, live.length),
        productCount: catalog?.meta.total ?? null,
    };
}

/** The category blocks: one product list per top category, plus the best sellers. */
export interface HomeCategories {
    lists: CategoryProducts[];
    bestSellers: CardProduct[];
}

export async function loadHomeCategories(tree: readonly CategoryNode[]): Promise<HomeCategories> {
    const roots = tree.slice(0, HOME_CATEGORY_LIMIT);
    const [bestSellers, ...lists] = await Promise.all([
        productRail({ sort: "popularity", limit: 9 }),
        ...roots.map((node) => productRail({ category: String(node.id), sort: "popularity", limit: 12 })),
    ]);
    return {
        bestSellers: bestSellers.map(toCardProduct),
        lists: roots.map((node, index) => ({ node, products: (lists[index] ?? []).map(toCardProduct) })),
    };
}

/** The lower rails: featured picks, newest, brands and (signed in) the recently viewed list. */
export interface HomeRails {
    featured: CardProduct[];
    newest: CardProduct[];
    /** Up to 18 brands, the ones with a logo first. */
    brands: BrandTileData[];
    /** How many named brands the shop has. */
    brandCount: number;
    /** A signed-in shopper's views from the API; `null` for guests (their list is in the browser). */
    recent: CardProduct[] | null;
}

export async function loadHomeRails(): Promise<HomeRails> {
    const [featured, newest, brands, me] = await Promise.all([
        productRail(FEATURED_RAIL),
        productRail(NEWEST_RAIL),
        getBrands().catch(() => []),
        getMe().catch(() => null),
    ]);
    const recent = me ? (await getRecentlyViewed(12).catch(() => [])).map((row) => toCardProduct(row.product)) : null;
    const named = toBrandTiles(brands);
    return {
        featured: featured.map(toCardProduct),
        newest: newest.map(toCardProduct),
        brands: [...named.filter((b) => b.image), ...named.filter((b) => !b.image)].slice(0, 18),
        brandCount: named.length,
        recent,
    };
}
