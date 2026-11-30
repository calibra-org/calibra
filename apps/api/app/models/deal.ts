import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { DealSchema } from "#database/schema";
import Product from "#models/product";
import ProductVariation from "#models/product_variation";

/**
 * A curated deal: a product (or one variation) sold at `dealPrice` inside `[startsAt, endsAt)`,
 * optionally capped (`quantityCap` / `quantitySold`) and limited per order. The pricing rules live
 * in `#services/merchandising/deal_rules`; the reservation counter in `#services/merchandising/deal_service`.
 */
export default class Deal extends DealSchema {
    static table = "deals";

    @belongsTo(() => Product, { foreignKey: "productId" })
    declare product: BelongsTo<typeof Product>;

    @belongsTo(() => ProductVariation, { foreignKey: "variationId" })
    declare variation: BelongsTo<typeof ProductVariation>;
}
