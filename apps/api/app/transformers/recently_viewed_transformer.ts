import { BaseTransformer } from "@adonisjs/core/transformers";

import type RecentlyViewedProduct from "#models/recently_viewed_product";

/** One recently viewed product: when it was last viewed plus its live storefront card. */
export default class RecentlyViewedTransformer extends BaseTransformer<{
    row: RecentlyViewedProduct;
    product: Record<string, unknown>;
}> {
    toObject() {
        const { row, product } = this.resource;
        return {
            product_id: Number(row.productId),
            viewed_at: row.viewedAt?.toISO() ?? null,
            product,
        };
    }
}
