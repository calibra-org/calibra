import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { OrderCouponLineSchema } from "#database/schema";
import Order from "#models/order";

/**
 * A discount on an order. `coupon` lines come from a shop coupon; a `manual` line (no coupon) is a
 * sales invoice's document discount (`docs/invoices.md` §4.3), which the coupons reports leave out.
 */
export default class OrderCouponLine extends OrderCouponLineSchema {
    static table = "order_coupon_lines";

    declare kind: "coupon" | "manual";

    @belongsTo(() => Order, { foreignKey: "orderId" })
    declare order: BelongsTo<typeof Order>;
}
