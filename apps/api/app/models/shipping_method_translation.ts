import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { ShippingMethodTranslationSchema } from "#database/schema";
import ShippingMethod from "#models/shipping_method";

/** A shipping method's checkout title + short description in one locale. */
export default class ShippingMethodTranslation extends ShippingMethodTranslationSchema {
    static table = "shipping_method_translations";

    @belongsTo(() => ShippingMethod, { foreignKey: "shippingMethodId" })
    declare method: BelongsTo<typeof ShippingMethod>;
}
