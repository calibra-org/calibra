import "server-only";
import { type CardProduct, toCardProduct } from "#/lib/client/card-product";
import {
    getBrands,
    getDeals,
    getHomeCollections,
    getMe,
    getPlacements,
    getRecentlyViewed,
    listProducts,
    type Product,
    productRail,
    type StorefrontPlacement,
} from "#/lib/data";
import { routes } from "#/lib/routes";

import { largeProductImage } from "../lib/banners";
import { type BrandTileData, toBrandTiles } from "../lib/brands";
import type { CategoryNode } from "../lib/category-tree";
import { type CategoryProducts, pickHeroProducts } from "../lib/home";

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
 * The deals band reads the API's deals block: the shop's curated live deals in its own order, else
 * (fallback on) today's on-sale products soonest-ending first, else nothing — the band hides.
 */
export async function loadHomeTop(): Promise<HomeTop> {
    const [featured, newestPage, deals, placements] = await Promise.all([
        /** The same queries as the lower rails (`loadHomeRails`), so each is fetched once per render. */
        productRail(FEATURED_RAIL),
        /** The unfiltered newest list also counts the whole catalog (`meta.total`): no separate count probe. */
        listProducts(NEWEST_RAIL).catch(() => null),
        getDeals(null, 16),
        getPlacements(),
    ]);
    const newest = newestPage?.data ?? [];
    return {
        placements,
        hero: pickHeroProducts(featured.map(toHeroProduct), newest.map(toHeroProduct)),
        deals: deals.products.map(toCardProduct),
        dealsEndAt: deals.ends_at,
        dealCount: deals.source === "none" ? 0 : deals.total,
        productCount: newestPage?.meta.total ?? null,
    };
}

/** The category blocks: one product list per top category, plus the best sellers. */
export interface HomeCategories {
    lists: CategoryProducts[];
    bestSellers: CardProduct[];
    /**
     * What the shop's best-seller rank is based on (`meta.ranked_by`, D11): `sales` once the shop
     * clears the best-seller bar, else `engagement` (the rail is then titled "Most viewed").
     */
    bestSellersRankedBy: "sales" | "engagement";
}

export async function loadHomeCategories(tree: readonly CategoryNode[]): Promise<HomeCategories> {
    const roots = tree.slice(0, HOME_CATEGORY_LIMIT);
    const [bestSellers, ...lists] = await Promise.all([
        listProducts({ sort: "popularity", limit: 9 }).catch(() => null),
        ...roots.map((node) => productRail({ category: String(node.id), sort: "popularity", limit: 12 })),
    ]);
    return {
        bestSellers: (bestSellers?.data ?? []).map(toCardProduct),
        bestSellersRankedBy: bestSellers?.meta.ranked_by === "sales" ? "sales" : "engagement",
        lists: roots.map((node, index) => ({ node, products: (lists[index] ?? []).map(toCardProduct) })),
    };
}

/** The lower rails: featured picks, curated collections, newest and brands (public data only). */
export interface HomeRails {
    /** The automatic picks rail; empty when curated collection rails replace it or the fallback is off. */
    featured: CardProduct[];
    /** Collections the shop shows on the home, in its order (each links to its collection page). */
    collections: { title: string; href: string; products: CardProduct[] }[];
    newest: CardProduct[];
    /** Up to 18 brands, the ones with a logo first. */
    brands: BrandTileData[];
    /** How many named brands the shop has. */
    brandCount: number;
}

export async function loadHomeRails(): Promise<HomeRails> {
    const [featured, newest, brands, curated] = await Promise.all([
        productRail(FEATURED_RAIL),
        productRail(NEWEST_RAIL),
        getBrands().catch(() => []),
        getHomeCollections(),
    ]);
    const collections = curated.rails.map((rail) => ({
        title: rail.collection.title,
        href: routes.collection.generate({ slug: rail.collection.slug }),
        products: rail.products.map(toCardProduct),
    }));
    /** Curated home collections replace the automatic picks; with none live they come back unless switched off. */
    const showPicks = collections.length === 0 && curated.fallback_enabled;
    const named = toBrandTiles(brands);
    return {
        featured: showPicks ? featured.map(toCardProduct) : [],
        collections,
        newest: newest.map(toCardProduct),
        brands: [...named.filter((b) => b.image), ...named.filter((b) => !b.image)].slice(0, 18),
        brandCount: named.length,
    };
}

/**
 * PERSONAL, kept apart from the public loaders above so they can be cached per shop: a signed-in
 * shopper's recently viewed products from the API, `null` for guests (their list lives in the
 * browser and loads after mount).
 */
export async function loadHomeRecent(): Promise<CardProduct[] | null> {
    const me = await getMe().catch(() => null);
    if (!me) return null;
    return (await getRecentlyViewed(12).catch(() => [])).map((row) => toCardProduct(row.product));
}
