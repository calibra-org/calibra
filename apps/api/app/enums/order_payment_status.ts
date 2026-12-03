import { OrderStatus } from "#enums/order_status";

/**
 * Where the money for an order stands, derived on read (never stored) by
 * {@link resolveOrderPaymentStatus}. This is the one answer every surface shows — admin list,
 * preview, detail, dashboard and the shopper's account — so "paid" never depends on which payment
 * attempt a client happens to look at.
 *
 * Offline gateways (`cod`, `bank_transfer`) mark their attempt `verified` at checkout because no
 * PSP callback will ever come; that is NOT money in hand. They stay `awaiting_collection` /
 * `awaiting_transfer` until the shop confirms receipt, which moves the order out of `on_hold` and
 * stamps `date_paid_at`.
 */
export enum OrderPaymentStatus {
    /** Money received: a redirect PSP verified it, or the shop confirmed an offline payment. */
    Paid = "paid",
    /** Online gateway; the shopper has not completed the payment yet. */
    AwaitingPayment = "awaiting_payment",
    /** Cash on delivery; the courier has not collected yet. */
    AwaitingCollection = "awaiting_collection",
    /** Bank transfer; the shop has not confirmed the deposit yet. */
    AwaitingTransfer = "awaiting_transfer",
    /** The payment was declined / not verified (order `failed`). */
    Failed = "failed",
    /** The order was cancelled before any money was received. */
    Cancelled = "cancelled",
    /** Refunds cover the whole order. */
    Refunded = "refunded",
    /** Some, but not all, of a paid order has been refunded. */
    PartiallyRefunded = "partially_refunded",
}

export const ORDER_PAYMENT_STATUS_VALUES = [
    OrderPaymentStatus.Paid,
    OrderPaymentStatus.AwaitingPayment,
    OrderPaymentStatus.AwaitingCollection,
    OrderPaymentStatus.AwaitingTransfer,
    OrderPaymentStatus.Failed,
    OrderPaymentStatus.Cancelled,
    OrderPaymentStatus.Refunded,
    OrderPaymentStatus.PartiallyRefunded,
] as const;

/**
 * Offline gateway codes and the status an order paid with them waits in. These gateways have no
 * redirect / callback (`capabilities.redirect === false`), so the shop confirms receipt by hand.
 */
export const OFFLINE_PAYMENT_METHODS: Readonly<Record<string, OrderPaymentStatus>> = {
    cod: OrderPaymentStatus.AwaitingCollection,
    bank_transfer: OrderPaymentStatus.AwaitingTransfer,
};

/** True for a gateway code whose payment the shop must confirm manually. */
export function isOfflinePaymentMethod(code: string | null | undefined): boolean {
    return typeof code === "string" && Object.hasOwn(OFFLINE_PAYMENT_METHODS, code);
}

/** Order statuses only reachable through a paid edge of the state machine. */
const PAID_ORDER_STATUSES: ReadonlySet<string> = new Set([OrderStatus.Processing, OrderStatus.Completed]);

/**
 * True once money was received for the order: `date_paid_at` is stamped, or the order sits in a
 * status only a paid edge reaches. The latest payment attempt is deliberately not consulted.
 */
export function isPaymentReceived(order: { status: OrderStatus | string; datePaidAt: unknown }): boolean {
    return (order.datePaidAt !== null && order.datePaidAt !== undefined) || PAID_ORDER_STATUSES.has(order.status);
}

export interface OrderPaymentStatusInput {
    status: OrderStatus | string;
    /** Stamped by the state machine's paid edges (`pending|on_hold → processing`). */
    datePaidAt: unknown;
    paymentMethodCode: string | null | undefined;
    grandTotal: number;
    /** Sum of `order_refunds.amount_minor`. */
    refundedTotal: number;
}

/**
 * The single derivation of {@link OrderPaymentStatus}. Money received is decided by the order
 * itself — `date_paid_at` or a status only a paid edge reaches — never by the latest payment
 * attempt, whose `verified` means "accepted" for offline gateways.
 */
export function resolveOrderPaymentStatus(input: OrderPaymentStatusInput): OrderPaymentStatus {
    const refunded = Math.max(0, input.refundedTotal);
    if (input.status === OrderStatus.Refunded) return OrderPaymentStatus.Refunded;
    if (refunded > 0) {
        return refunded >= input.grandTotal ? OrderPaymentStatus.Refunded : OrderPaymentStatus.PartiallyRefunded;
    }
    if (isPaymentReceived(input)) return OrderPaymentStatus.Paid;
    if (input.status === OrderStatus.Failed) return OrderPaymentStatus.Failed;
    if (input.status === OrderStatus.Cancelled) return OrderPaymentStatus.Cancelled;
    /** A draft is not placed yet: nobody is collecting or transferring anything for it. */
    if (input.status === OrderStatus.Draft) return OrderPaymentStatus.AwaitingPayment;
    const code = input.paymentMethodCode;
    if (typeof code === "string" && Object.hasOwn(OFFLINE_PAYMENT_METHODS, code)) return OFFLINE_PAYMENT_METHODS[code];
    return OrderPaymentStatus.AwaitingPayment;
}
