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
 * A risk flag is the row's attention signal and outranks the payment pill (CELLS.md restraint rules 1
 * and 6: at most two coloured accents and one attention signal per row). With a flag beside the
 * status pill, the payment pill drops to neutral in that row only; its label still says the state.
 */
export function orderPaymentPillTone(status: OrderPaymentStatus, options: { hasRiskFlags?: boolean } = {}): StatusTone {
    if (options.hasRiskFlags === true) return "neutral";
    return PAYMENT_PILL_TONE[status];
}
