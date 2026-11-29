import { belongsTo, column, hasMany } from "@adonisjs/lucid/orm";
import type { BelongsTo, HasMany } from "@adonisjs/lucid/types/relations";

import { ReturnRequestSchema } from "#database/schema";
import type { ReturnReason, ReturnStatus } from "#enums/return_status";
import Customer from "#models/customer";
import Order from "#models/order";
import OrderRefund from "#models/order_refund";
import ReturnRequestItem from "#models/return_request_item";
import User from "#models/user";

/**
 * A shopper's return of delivered items. Status moves only through `ReturnService`; the refund
 * itself is an ordinary `order_refunds` row linked by `refundId`.
 */
export default class ReturnRequest extends ReturnRequestSchema {
    static table = "return_requests";

    @column()
    declare status: ReturnStatus;

    @column()
    declare reason: ReturnReason;

    /** Object keys of the shopper's photos — serialized explicitly so `pg` never sends a Postgres array. */
    @column({ prepare: (value: unknown) => JSON.stringify(Array.isArray(value) ? value : []) })
    declare photos: string[];

    @belongsTo(() => Order, { foreignKey: "orderId" })
    declare order: BelongsTo<typeof Order>;

    @belongsTo(() => Customer, { foreignKey: "customerId" })
    declare customer: BelongsTo<typeof Customer>;

    @belongsTo(() => OrderRefund, { foreignKey: "refundId" })
    declare refund: BelongsTo<typeof OrderRefund>;

    @belongsTo(() => User, { foreignKey: "decidedByUserId" })
    declare decidedBy: BelongsTo<typeof User>;

    @hasMany(() => ReturnRequestItem, { foreignKey: "returnRequestId" })
    declare items: HasMany<typeof ReturnRequestItem>;
}
