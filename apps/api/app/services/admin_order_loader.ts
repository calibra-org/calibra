import type Order from "#models/order";
import { loadRefundedTotal } from "#services/order_refunded_total";

/**
 * Loads every relation `OrderTransformer.forAdmin()` reads: the line items (with the product's
 * gallery and the variation's own image, so each line gets a thumbnail), both address snapshots,
 * shipping / tax / coupon / fee lines, the status history, meta, and the linked customer with its
 * auth user, plus the `refunded_total` aggregate the payment status is derived from (the contact phone / email of an OTP shopper lives on the user row).
 *
 * Shared by every admin endpoint that answers with the full order so the payload never differs by
 * which mutation produced it.
 */
export async function loadAdminOrder(order: Order): Promise<void> {
    await order.load("lineItems", (lines) => {
        lines
            .orderBy("id", "asc")
            .preload("product", (product) => product.preload("images", (images) => images.preload("media")))
            .preload("variation", (variation) => variation.preload("image"));
    });
    await order.load("billingAddress");
    await order.load("shippingAddress");
    await order.load("shippingLines");
    await order.load("taxLines");
    await order.load("statusHistory");
    await order.load("couponLines");
    await order.load("feeLines");
    await order.load("meta");
    await order.load("customer", (customer) => customer.preload("user"));
    await loadRefundedTotal(order);
}
