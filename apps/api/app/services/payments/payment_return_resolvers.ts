import type Order from "#models/order";
import type PaymentAttempt from "#models/payment_attempt";
import { SALES_INVOICE_ORDER_SOURCE } from "#services/sales_invoices/invoice_rules";

/**
 * Where a payment ended, as the page the shopper returns to shows it. `reason` is a stable code of
 * `payments.reasons.*`, present unless the payment succeeded.
 */
export interface PaymentReturn {
    outcome: "success" | "failed" | "pending";
    reason: string | null;
}

/** The page of `order`'s own flow, or `null` for the shop's normal return page. */
export type PaymentReturnResolver = (order: Order, attempt: PaymentAttempt, result: PaymentReturn) => Promise<string | null>;

/**
 * Return pages by `orders.created_via` (`docs/invoices.md` §4.7). An order that is not a checkout
 * order sends the shopper back to its own page: the generic success page would offer a retry that
 * bypasses it. Every source without an entry keeps the generic pages.
 */
export const paymentReturnResolvers = new Map<string, PaymentReturnResolver>([
    [
        SALES_INVOICE_ORDER_SOURCE,
        async (order, _attempt, result) => {
            const { salesInvoiceReturnUrl } = await import("#services/sales_invoices/return_url");
            return salesInvoiceReturnUrl(Number(order.id), result);
        },
    ],
]);
