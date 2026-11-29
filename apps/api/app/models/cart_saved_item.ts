import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { CartSavedItemSchema } from "#database/schema";
import Cart from "#models/cart";
import Product from "#models/product";
import ProductVariation from "#models/product_variation";

/** One "next purchase" (save for later) row on a cart: the variant, quantity and unit price at save time. */
export default class CartSavedItem extends CartSavedItemSchema {
    static table = "cart_saved_items";

    @belongsTo(() => Cart, { foreignKey: "cartId" })
    declare cart: BelongsTo<typeof Cart>;

    @belongsTo(() => Product, { foreignKey: "productId" })
    declare product: BelongsTo<typeof Product>;

    @belongsTo(() => ProductVariation, { foreignKey: "variationId" })
    declare variation: BelongsTo<typeof ProductVariation>;
}
