import { belongsTo, column } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { DeliverySlotConfigSchema } from "#database/schema";
import ShippingMethod from "#models/shipping_method";

/**
 * `pg` sends a JS array as a Postgres array literal (`{1,2}`), which a `jsonb` column rejects, so
 * the array-valued columns are serialized explicitly.
 */
function jsonbArray(value: unknown): string {
    return JSON.stringify(Array.isArray(value) ? value : []);
}

/**
 * A shipping method's delivery calendar: which weekdays it delivers on, how much notice it needs,
 * how far ahead shoppers may book, per-weekday surcharges and closed dates. The time windows live
 * in `DeliverySlotWindow`. One row per method; no row (or `enabled = false`) means the method has
 * no time slots and checkout asks for none.
 */
export default class DeliverySlotConfig extends DeliverySlotConfigSchema {
    static table = "delivery_slot_configs";

    /** Luxon weekdays (1 = Monday … 7 = Sunday). */
    @column({ prepare: jsonbArray })
    declare deliveryDays: number[];

    /** `YYYY-MM-DD` dates (Tehran calendar) without deliveries. */
    @column({ prepare: jsonbArray })
    declare closedDates: string[];

    @belongsTo(() => ShippingMethod, { foreignKey: "shippingMethodId" })
    declare method: BelongsTo<typeof ShippingMethod>;
}
