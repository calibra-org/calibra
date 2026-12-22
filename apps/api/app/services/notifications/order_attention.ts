import { OrderPaymentStatus, resolveOrderPaymentStatus } from "#enums/order_payment_status";
import { OrderStatus } from "#enums/order_status";
import Order from "#models/order";
import OrderStatusHistory from "#models/order_status_history";
import { listedOrders } from "#services/orders/listed_orders";

/** Where the money stands when a new order is work for the shop: paid, or to be paid outside the site. */
const ACTIONABLE: ReadonlySet<OrderPaymentStatus> = new Set([
    OrderPaymentStatus.Paid,
    OrderPaymentStatus.AwaitingCollection,
    OrderPaymentStatus.AwaitingTransfer,
]);

/**
 * The orders among `orderIds` that are news to `userId`. An order is placed the moment the shopper
 * leaves for the bank, and many never pay, so an online order counts only once it is paid. One the
 * reader placed is not news to them either.
 */
export async function ordersNeedingAttention(orderIds: readonly number[], userId: number): Promise<Set<number>> {
    const ids = [...new Set(orderIds)];
    if (ids.length === 0) return new Set();
    const orders = await Order.query()
        .apply(listedOrders)
        .whereIn("id", ids)
        .whereNull("deleted_at")
        .select("id", "status", "date_paid_at", "payment_method_code_snapshot", "grand_total");
    const own = await OrderStatusHistory.query()
        .whereIn("order_id", ids)
        .where("from_status", OrderStatus.Draft)
        .where("changed_by_user_id", userId)
        .select("order_id");
    const mine = new Set(own.map((row) => Number(row.orderId)));
    return new Set(
        orders
            .filter((order) => {
                const payment = resolveOrderPaymentStatus({
                    status: order.status,
                    datePaidAt: order.datePaidAt,
                    paymentMethodCode: order.paymentMethodCodeSnapshot,
                    grandTotal: Number(order.grandTotal),
                    refundedTotal: 0,
                });
                return ACTIONABLE.has(payment) && !mine.has(Number(order.id));
            })
            .map((order) => Number(order.id)),
    );
}
