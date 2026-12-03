import type Order from "#models/order";
import { withDeletedActors } from "#services/deleted_admins";
import { loadRefundedTotal } from "#services/order_refunded_total";
import { resolveVariantTerms, snapshotVariantTerms } from "#services/order_variant_terms";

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
    await order.load("statusHistory", (history) => history.preload("changedByUser"));
    await withDeletedActors(order.statusHistory ?? [], "changedByUserId", "changedByUser");
    await order.load("couponLines");
    await order.load("feeLines");
    await order.load("meta");
    await order.load("customer", (customer) => customer.preload("user"));
    await loadRefundedTotal(order);
    await loadVariantTerms(order);
}

/**
 * Older lines carry no `variant_terms` in their snapshot: resolve their variation's current term
 * names once for the whole order (`$extras.variantTerms`), so every line can show «مشکی / ۱۲۸GB».
 */
async function loadVariantTerms(order: Order): Promise<void> {
    const missing = (order.lineItems ?? []).filter(
        (line) => line.variationId !== null && snapshotVariantTerms(line.attributesSnapshot) === null,
    );
    if (missing.length === 0) return;
    const terms = await resolveVariantTerms(missing.map((line) => line.variationId as number | bigint));
    for (const line of missing) line.$extras.variantTerms = terms.get(Number(line.variationId)) ?? null;
}
