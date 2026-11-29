import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { WishlistItemSchema } from "#database/schema";
import Product from "#models/product";
import Wishlist from "#models/wishlist";

/** A product saved to one of a customer's lists. */
export default class WishlistItem extends WishlistItemSchema {
    static table = "wishlist_items";

    @belongsTo(() => Wishlist, { foreignKey: "wishlistId" })
    declare wishlist: BelongsTo<typeof Wishlist>;

    @belongsTo(() => Product, { foreignKey: "productId" })
    declare product: BelongsTo<typeof Product>;
}
