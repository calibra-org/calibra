import { hasMany } from "@adonisjs/lucid/orm";
import type { HasMany } from "@adonisjs/lucid/types/relations";

import { WishlistSchema } from "#database/schema";
import WishlistItem from "#models/wishlist_item";

/** A customer's named product list. Exactly one per customer is the default ("favourites", the heart). */
export default class Wishlist extends WishlistSchema {
    static table = "wishlists";

    @hasMany(() => WishlistItem, { foreignKey: "wishlistId" })
    declare items: HasMany<typeof WishlistItem>;
}
