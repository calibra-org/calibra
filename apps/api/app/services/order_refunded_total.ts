import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";

import type Order from "#models/order";

/**
 * Adds the `refunded_total` aggregate (sum of `order_refunds.amount_minor`) to an order list query.
 * `OrderTransformer` reads it from `$extras` to tell `paid` from `partially_refunded` / `refunded`.
 */
export function withRefundedTotal<T extends ModelQueryBuilderContract<typeof Order, Order>>(builder: T): T {
    builder.withAggregate("refunds", (refunds) => refunds.sum("amount_minor").as("refunded_total"));
    return builder;
}

/** Loads the same `refunded_total` aggregate onto an already-fetched order. */
export async function loadRefundedTotal(order: Order): Promise<void> {
    await order.loadAggregate("refunds", (refunds) => refunds.sum("amount_minor").as("refunded_total"));
}
