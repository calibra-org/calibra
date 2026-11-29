import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { DeliverySlotWindowSchema } from "#database/schema";
import ShippingMethod from "#models/shipping_method";

/**
 * One delivery time window of a shipping method (e.g. 09:00–13:00), with an optional per-day
 * capacity and a surcharge in Rial minor units. Shown in `position` order (set by drag and drop).
 */
export default class DeliverySlotWindow extends DeliverySlotWindowSchema {
    static table = "delivery_slot_windows";

    @belongsTo(() => ShippingMethod, { foreignKey: "shippingMethodId" })
    declare method: BelongsTo<typeof ShippingMethod>;
}
