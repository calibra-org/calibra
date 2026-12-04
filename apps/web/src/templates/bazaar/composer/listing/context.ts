import type { PageContext, SectionRenderer } from "#/composer/runtime/types";
import type { CategoryLandingModel } from "#/lib/page-models/catalog";

import type { ShopBrand } from "../../shell/brand";
import type { CategoryViewData } from "../../views/category";

/**
 * A category page's shared payload for its sections: the category (tree node, crumbs, sub-category
 * tiles, description), the landing's one-pass rails (`null` on the listing), and its product count.
 */
export interface ListingShell {
    brand: ShopBrand;
    category: CategoryViewData;
    landing: CategoryLandingModel | null;
    /** Products in the category (the landing's count, or the listing's results). */
    total: number;
    /** Personal recommendations are live for this shop (`ShellData.recsActive`): the W19 shortcuts island. */
    recsActive?: boolean;
}

export type ListingContext = PageContext<ListingShell>;

export type ListingRenderer<Data = unknown> = SectionRenderer<Record<string, unknown>, ListingShell, Data>;
