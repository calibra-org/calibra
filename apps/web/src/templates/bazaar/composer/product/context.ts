import type { PageContext, SectionRenderer } from "#/composer/runtime/types";

import type { ReviewAuthor } from "../../pdp/reviews";
import type { ProductViewData } from "../../views/product";

/**
 * The product page's shared payload for its sections: everything the route loaded in its one pass
 * (product model, rails, recently viewed), plus what the view derives once (brand link, the leaf
 * category, the review author).
 */
export interface ProductShell {
    data: ProductViewData;
    brand: { name: string; href: string } | null;
    category: { name: string; href: string } | null;
    author: ReviewAuthor;
}

export type ProductContext = PageContext<ProductShell>;

export type ProductRenderer<Data = unknown> = SectionRenderer<Record<string, unknown>, ProductShell, Data>;
