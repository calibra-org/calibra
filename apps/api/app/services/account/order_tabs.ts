import db from "@adonisjs/lucid/services/db";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";

import { OrderStatus } from "#enums/order_status";
import { ACTIVE_RETURN_STATUSES } from "#enums/return_status";
import Order from "#models/order";
import { listedOrders } from "#services/orders/listed_orders";

/**
 * The shopper's order tabs, Digikala-style:
 *
 * - `current` — still moving: awaiting payment, on hold, or being prepared / shipped.
 * - `delivered` — completed orders with no return on them.
 * - `returned` — fully refunded orders, or orders with a live return request.
 * - `cancelled` — cancelled by the shopper / shop, or whose payment failed.
 */
export const ACCOUNT_ORDER_TABS = ["current", "delivered", "returned", "cancelled"] as const;

export type AccountOrderTab = (typeof ACCOUNT_ORDER_TABS)[number];

const CURRENT_STATUSES = [OrderStatus.Pending, OrderStatus.OnHold, OrderStatus.Processing];
const CANCELLED_STATUSES = [OrderStatus.Cancelled, OrderStatus.Failed];

type OrderQuery = ModelQueryBuilderContract<typeof Order, Order>;

/** `EXISTS` a return request on the order that is still live (not rejected / cancelled). */
function hasActiveReturn(q: OrderQuery): void {
    q.whereExists((sub) => {
        sub.from("return_requests as rr")
            .whereColumn("rr.order_id", "orders.id")
            .whereIn("rr.status", ACTIVE_RETURN_STATUSES as string[]);
    });
}

/** Narrow an orders query to one tab. */
export function applyOrderTab(query: OrderQuery, tab: AccountOrderTab): void {
    switch (tab) {
        case "current":
            query.whereIn("status", CURRENT_STATUSES);
            return;
        case "delivered":
            query.where("status", OrderStatus.Completed).whereNot((q) => hasActiveReturn(q));
            return;
        case "returned":
            query.where((q) => {
                q.where("status", OrderStatus.Refunded).orWhere((inner) => {
                    inner.where("status", OrderStatus.Completed);
                    hasActiveReturn(inner);
                });
            });
            return;
        case "cancelled":
            query.whereIn("status", CANCELLED_STATUSES);
            return;
    }
}

/** The tab an order belongs to, given whether it carries a live return request. */
export function tabForOrder(status: string, hasLiveReturn: boolean): AccountOrderTab | null {
    if ((CURRENT_STATUSES as string[]).includes(status)) return "current";
    if ((CANCELLED_STATUSES as string[]).includes(status)) return "cancelled";
    if (status === OrderStatus.Refunded) return "returned";
    if (status === OrderStatus.Completed) return hasLiveReturn ? "returned" : "delivered";
    return null;
}

/**
 * Count every tab for one customer in one query (each order's status plus whether it carries a
 * live return; `db.raw` only builds the select expression — the query itself rides the request
 * transaction through the model). Drafts and soft-deleted orders never count.
 */
export async function countOrderTabs(customerId: number): Promise<Record<AccountOrderTab, number>> {
    const rows = (await Order.query()
        .apply(listedOrders)
        .where("customer_id", customerId)
        .whereNot("status", OrderStatus.Draft)
        .whereNull("deleted_at")
        .select("status")
        .select(
            db.raw(
                `EXISTS (SELECT 1 FROM return_requests rr WHERE rr.order_id = orders.id AND rr.status IN (${ACTIVE_RETURN_STATUSES.map(() => "?").join(", ")})) AS has_return`,
                [...ACTIVE_RETURN_STATUSES],
            ),
        )
        .pojo()) as Array<{ status: string; has_return: boolean }>;

    const counts: Record<AccountOrderTab, number> = { current: 0, delivered: 0, returned: 0, cancelled: 0 };
    for (const row of rows) {
        const tab = tabForOrder(row.status, Boolean(row.has_return));
        if (tab) counts[tab] += 1;
    }
    return counts;
}
