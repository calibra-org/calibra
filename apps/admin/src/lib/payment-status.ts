import type { StatusTone } from "#/components/StatusBadge";

/**
 * The server-computed `payment_status` of an order (`OrderPaymentStatus` on the API). The admin
 * never derives "paid" itself: offline gateways (`cod`, `bank_transfer`) mark their payment
 * attempt `verified` at checkout only in the "accepted" sense, so reading attempts as payment
 * showed unpaid cash-on-delivery orders as paid.
 */
export const ORDER_PAYMENT_STATUSES = [
    "paid",
    "awaiting_payment",
    "awaiting_collection",
    "awaiting_transfer",
    "failed",
    "cancelled",
    "refunded",
    "partially_refunded",
] as const;

export type OrderPaymentStatus = (typeof ORDER_PAYMENT_STATUSES)[number];

/** Narrows the wire value; an unknown or missing value reads as "awaiting payment", never as paid. */
export function normalisePaymentStatus(value: unknown): OrderPaymentStatus {
    return typeof value === "string" && (ORDER_PAYMENT_STATUSES as readonly string[]).includes(value)
        ? (value as OrderPaymentStatus)
        : "awaiting_payment";
}

/**
 * Badge tone per status. Only money in hand is green; every "still waiting" state is amber so a
 * cash-on-delivery order can never be mistaken for a paid one at a glance.
 */
const TONE: Record<OrderPaymentStatus, StatusTone> = {
    paid: "success",
    awaiting_payment: "warning",
    awaiting_collection: "warning",
    awaiting_transfer: "warning",
    failed: "danger",
    cancelled: "neutral",
    refunded: "danger",
    partially_refunded: "info",
};

export function paymentStatusTone(status: OrderPaymentStatus): StatusTone {
    return TONE[status];
}

/** Statuses in which the shop has received the order's money (some may since have been refunded). */
export function isPaymentReceived(status: OrderPaymentStatus): boolean {
    return status === "paid" || status === "partially_refunded" || status === "refunded";
}

/** Offline payments the shop confirms by hand with "Mark payment received". */
export function isAwaitingOfflinePayment(status: OrderPaymentStatus): boolean {
    return status === "awaiting_collection" || status === "awaiting_transfer";
}

/** Gateways with no PSP callback; their attempt is `verified` at checkout without any money moving. */
const OFFLINE_GATEWAYS: ReadonlySet<string> = new Set(["cod", "bank_transfer"]);

/**
 * The status key to show for one payment attempt. An offline gateway's `verified` attempt only
 * means "accepted at checkout", so it reads `accepted` (neutral) instead of the PSP's "paid".
 */
export function attemptDisplayStatus(attempt: { status: string; gateway_code?: string | null }): string {
    if (attempt.status === "verified" && OFFLINE_GATEWAYS.has(attempt.gateway_code ?? "")) return "accepted";
    return attempt.status;
}

/** Amount received for the order: the grand total once paid, otherwise nothing. */
export function amountReceived(order: { paymentStatus: OrderPaymentStatus; grandTotal: number }): number {
    return isPaymentReceived(order.paymentStatus) ? order.grandTotal : 0;
}
