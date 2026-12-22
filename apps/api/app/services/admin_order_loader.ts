import type Order from "#models/order";
import SalesInvoice from "#models/sales_invoice";
import { withDeletedActors } from "#services/deleted_admins";
import { loadRefundedTotal } from "#services/order_refunded_total";
import { resolveVariantTerms, snapshotVariantTerms } from "#services/order_variant_terms";
import { type SalesInvoiceKind, SALES_INVOICE_ORDER_SOURCE } from "#services/sales_invoices/invoice_rules";
import { documentNumber } from "#services/sales_invoices/sending";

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
    await loadSalesInvoice(order);
}

/** The sales invoice an order was made from, as the order names it. */
export interface SalesInvoiceOrderRef {
    id: number;
    kind: SalesInvoiceKind;
    /** The number its kind prints. */
    number: number | null;
}

/** Links a sales invoice's order back to the document (`$extras.salesInvoice`). */
async function loadSalesInvoice(order: Order): Promise<void> {
    if (order.createdVia !== SALES_INVOICE_ORDER_SOURCE) return;
    const invoice = await SalesInvoice.query().where("order_id", Number(order.id)).first();
    if (!invoice) return;
    order.$extras.salesInvoice = {
        id: Number(invoice.id),
        kind: invoice.kind,
        number: documentNumber(invoice),
    } satisfies SalesInvoiceOrderRef;
}

/**
 * Older lines carry no `variant_terms` in their snapshot: resolve their variation's current term
 * names once for the whole order (`$extras.variantTerms`), so every line can show «مشکی / ۱۲۸GB».
 */
export async function loadVariantTerms(order: Order): Promise<void> {
    const missing = (order.lineItems ?? []).filter(
        (line) => line.variationId !== null && snapshotVariantTerms(line.attributesSnapshot) === null,
    );
    if (missing.length === 0) return;
    const terms = await resolveVariantTerms(missing.map((line) => line.variationId as number | bigint));
    for (const line of missing) line.$extras.variantTerms = terms.get(Number(line.variationId)) ?? null;
}
