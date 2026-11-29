import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { ReturnRequestItemSchema } from "#database/schema";
import OrderLineItem from "#models/order_line_item";
import ReturnRequest from "#models/return_request";

/** One returned order line and how many of its units go back. */
export default class ReturnRequestItem extends ReturnRequestItemSchema {
    static table = "return_request_items";

    @belongsTo(() => ReturnRequest, { foreignKey: "returnRequestId" })
    declare returnRequest: BelongsTo<typeof ReturnRequest>;

    @belongsTo(() => OrderLineItem, { foreignKey: "orderLineItemId" })
    declare lineItem: BelongsTo<typeof OrderLineItem>;
}
