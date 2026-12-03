import type { StatusTone } from "#/components/StatusBadge";
import type { OrderPaymentStatus } from "#/lib/payment-status";

/**
 * The orders grid's payment pill (CELLS.md kind 5): a dotless attention pill beside the status
 * column's dot pill. It follows the approved prototype, not the detail page's badge: money in hand
 * is green, a failed attempt red, an online payment still owed amber, and cash on delivery neutral
 * (nothing to chase until the courier collects). Refunds read neutral here because the order's
 * status pill already says «بازگشت‌داده‌شده», so the row signals it once.
 */
const PAYMENT_PILL_TONE: Readonly<Record<OrderPaymentStatus, StatusTone>> = {
    paid: "success",
    awaiting_payment: "warning",
    awaiting_collection: "neutral",
    awaiting_transfer: "warning",
    failed: "danger",
    cancelled: "neutral",
    refunded: "neutral",
    partially_refunded: "neutral",
};

/**
 * The payment pill's tone, from the payment state alone. A risk flag on the row no longer greys it:
 * a grey «پرداخت‌شده» read as "not really paid" (owner, 2026-12-03). The payment state is a fact and
 * keeps its colour; the risk flag keeps its own icon beside the status.
 */
export function orderPaymentPillTone(status: OrderPaymentStatus): StatusTone {
    return PAYMENT_PILL_TONE[status];
}
