import "server-only";
import { cache } from "react";

import type { PageContext, SectionRenderer } from "#/composer/runtime/types";
import { type CardProduct, toCardProduct } from "#/lib/client/card-product";
import { productRail } from "#/lib/data";

import { loadHomeCategories, loadHomeRails, loadHomeRecent, loadHomeTop } from "../../home/load-home";
import type { CategoryNode } from "../../lib/category-tree";
import { type CategoryRailSort, roundRobin } from "../../lib/home";
import type { ShopBrand } from "../../shell/brand";

/** The bazaar home's shared page payload (from `getBazaarShell()`). */
export interface HomeShell {
    brand: ShopBrand;
    tree: CategoryNode[];
    /** Personal recommendations are live for this shop (`ShellData.recsActive`). Absent = not live. */
    recsActive?: boolean;
}

export type HomeContext = PageContext<HomeShell>;

/** A home section renderer (settings typed loosely; each renderer narrows what it reads). */
export type HomeRenderer<Data = unknown> = SectionRenderer<Record<string, unknown>, HomeShell, Data>;

/**
 * The home's data, fetched once per request whatever the order or number of sections that read it
 * (React `cache`): above the fold (placements, hero products, deals, counts), the per-category lists
 * + best sellers, and the lower rails (featured / curated collections, newest, brands). Every product
 * list of the page leaves in one batched API call (`listProducts`). The signed-in shopper's recently
 * viewed list is the one PERSONAL loader (`homeRecent`), kept apart so the rest can be cached per shop.
 */
export const homeTop = cache(() => loadHomeTop());
export const homeCategories = cache((tree: CategoryNode[]) => loadHomeCategories(tree));
export const homeRails = cache(() => loadHomeRails());
export const homeRecent = cache(() => loadHomeRecent());

/**
 * The gallery-only sections' lists, one request per distinct query per render (two rails on the same
 * collection share it). Failures are empty lists (`productRail`), so a section hides, never breaks.
 */
export const collectionProducts = cache(async (slug: string, limit: number): Promise<CardProduct[]> =>
    (await productRail({ collection: slug, limit })).map(toCardProduct),
);
export const categoryProducts = cache(async (id: number, sort: CategoryRailSort, limit: number): Promise<CardProduct[]> =>
    (await productRail({ category: String(id), sort, limit })).map(toCardProduct),
);

/** The shop's catalog by one sort (the public fallback of "Related to items you viewed"). */
export const sortedProducts = cache(async (sort: "popularity" | "newest" | "trending", limit: number): Promise<CardProduct[]> =>
    (await productRail({ sort, limit })).map(toCardProduct),
);

/** How many products a category spotlight shows. */
export const SPOTLIGHT_SIZE = 4;

/**
 * A category spotlight's products: the category's own popular ones, topped up in turns from its
 * first sub-categories when it links fewer directly (products are usually linked to the leaves).
 * `childIds` is a comma list so React `cache` can key on it.
 */
export const spotlightProducts = cache(async (id: number, childIds: string): Promise<CardProduct[]> => {
    const own = await categoryProducts(id, "popularity", SPOTLIGHT_SIZE);
    const children = childIds ? childIds.split(",").map(Number).slice(0, SPOTLIGHT_SIZE) : [];
    if (own.length >= SPOTLIGHT_SIZE || children.length === 0) return own;
    const lists = await Promise.all(children.map((child) => categoryProducts(child, "popularity", SPOTLIGHT_SIZE)));
    return roundRobin([own, ...lists], SPOTLIGHT_SIZE);
});

/** Every category in the tree (the trust strip's count). */
export function countNodes(nodes: readonly CategoryNode[]): number {
    return nodes.reduce((sum, node) => sum + 1 + countNodes(node.children), 0);
}
