import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { RecentlyViewedProductSchema } from "#database/schema";
import Product from "#models/product";

/** One product a signed-in customer viewed, bumped to `viewed_at` on every view. */
export default class RecentlyViewedProduct extends RecentlyViewedProductSchema {
    static table = "recently_viewed_products";

    @belongsTo(() => Product, { foreignKey: "productId" })
    declare product: BelongsTo<typeof Product>;
}
