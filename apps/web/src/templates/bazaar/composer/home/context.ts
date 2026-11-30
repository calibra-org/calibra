import "server-only";
import { cache } from "react";

import type { PageContext, SectionRenderer } from "#/composer/runtime/types";

import { loadHomeCategories, loadHomeRails, loadHomeTop } from "../../home/load-home";
import type { CategoryNode } from "../../lib/category-tree";
import type { ShopBrand } from "../../shell/brand";

/** The bazaar home's shared page payload (from `getBazaarShell()`). */
export interface HomeShell {
    brand: ShopBrand;
    tree: CategoryNode[];
}

export type HomeContext = PageContext<HomeShell>;

/** A home section renderer (settings typed loosely; each renderer narrows what it reads). */
export type HomeRenderer<Data = unknown> = SectionRenderer<Record<string, unknown>, HomeShell, Data>;

/**
 * The home's data, fetched once per request whatever the order or number of sections that read it
 * (React `cache`): above the fold (placements, hero products, deals, counts), the per-category lists
 * + best sellers, and the lower rails (featured / curated collections, newest, brands, recently
 * viewed). Every call goes through `lib/data.ts`; a failed rail is an empty rail, never a broken page.
 */
export const homeTop = cache(() => loadHomeTop(0));
export const homeCategories = cache((tree: CategoryNode[]) => loadHomeCategories(tree));
export const homeRails = cache(() => loadHomeRails());

/** Every category in the tree (the trust strip's count). */
export function countNodes(nodes: readonly CategoryNode[]): number {
    return nodes.reduce((sum, node) => sum + 1 + countNodes(node.children), 0);
}
