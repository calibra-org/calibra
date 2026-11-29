import { BaseTransformer } from "@adonisjs/core/transformers";

import type Wishlist from "#models/wishlist";
import type WishlistItem from "#models/wishlist_item";

/** A list with its item count (the controller loads the count as `$extras.items_count`). */
export class WishlistTransformer extends BaseTransformer<Wishlist> {
    toObject() {
        const list = this.resource;
        return {
            id: Number(list.id),
            name: list.name,
            is_default: list.isDefault,
            item_count: Number(list.$extras.items_count ?? 0),
            created_at: list.createdAt?.toISO() ?? null,
            updated_at: list.updatedAt?.toISO() ?? null,
        };
    }
}

/** One saved product with its live storefront card (`null` once the product is no longer shoppable). */
export class WishlistItemTransformer extends BaseTransformer<{ item: WishlistItem; product: Record<string, unknown> | null }> {
    toObject() {
        const { item, product } = this.resource;
        return {
            id: Number(item.id),
            wishlist_id: Number(item.wishlistId),
            product_id: Number(item.productId),
            variation_id: item.variationId === null ? null : Number(item.variationId),
            added_at: item.createdAt?.toISO() ?? null,
            product,
        };
    }
}
