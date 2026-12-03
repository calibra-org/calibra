import { resolveReason } from "./activity";

/**
 * The order's history reasons as sentences (`docs/detail-pages.md` §1.9). The API writes stable codes
 * (`checkout.submit`, `payment.zarinpal.received`) and, for a few older paths, short English phrases
 * (`Marked shipped`, `Refund #1004`). Each maps to a key under `Orders.record.reasons`. An unknown
 * code is never shown raw; an owner's typed reason (a cancellation note) shows as written.
 */
export const ORDER_REASONS: Readonly<Record<string, string>> = {
    "checkout.submit": "checkoutSubmit",
    "Order created": "checkoutSubmit",
    "pay_link.retry": "payLinkRetry",
    payment_verified: "paymentVerified",
    "Marked shipped": "shipped",
    "Cancelled by customer": "cancelledByCustomer",
};

/** `payment.<gateway>.<outcome>`: the outcome decides the sentence, the gateway is named in it. */
const PAYMENT_OUTCOMES: Readonly<Record<string, string>> = {
    no_redirect: "paymentNoRedirect",
    received: "paymentReceived",
    received_after_shipment: "paymentReceivedAfterShipment",
    amount_mismatch: "paymentAmountMismatch",
    verify_failed: "paymentFailed",
    nok: "paymentCancelled",
    cancelled: "paymentCancelled",
    failed: "paymentFailed",
    expired: "paymentExpired",
};

export type OrderReason =
    /** A known code: `key` under `Orders.record.reasons`, with its values. */
    | { kind: "known"; key: string; values: { gateway?: string; code?: string; number?: string } }
    /** Text a person typed (a cancellation reason); shown as written. */
    | { kind: "text"; text: string }
    /** A code the admin does not know yet: «رویداد سیستمی», the code in a `title`. */
    | { kind: "unknown"; code: string };

const CODE_LIKE = /^[a-z0-9_]+(?:\.[a-z0-9_]+)+$|^[a-z]+(?:_[a-z]+)+$/;

/**
 * One history row's reason. `typedByPerson` is true when an owner or the customer made the change:
 * their free text is shown as written, while the same unknown string from the system is not.
 */
export function orderReason(reason: string | null | undefined, typedByPerson: boolean): OrderReason | null {
    if (reason === null || reason === undefined || reason.trim() === "") return null;
    const value = reason.trim();
    const exact = resolveReason(value, ORDER_REASONS);
    if (exact.known) return { kind: "known", key: exact.key, values: {} };

    const payment = /^payment\.([a-z0-9_]+)\.([a-z0-9_]+)$/.exec(value);
    if (payment !== null) {
        const [, gateway = "", outcome = ""] = payment;
        if (Object.hasOwn(PAYMENT_OUTCOMES, outcome)) {
            return { kind: "known", key: PAYMENT_OUTCOMES[outcome] as string, values: { gateway } };
        }
        if (outcome.startsWith("reconcile_")) return { kind: "known", key: "paymentReconciled", values: { gateway } };
        return { kind: "unknown", code: value };
    }

    const shipped = /^Shipped — (.+)$/.exec(value);
    if (shipped !== null) return { kind: "known", key: "shippedWithCode", values: { code: shipped[1] } };
    const refund = /^Refund #(\d+)$/.exec(value);
    if (refund !== null) return { kind: "known", key: "refundNumbered", values: { number: refund[1] } };
    const returned = /^Return #(\d+)$/.exec(value);
    if (returned !== null) return { kind: "known", key: "returnNumbered", values: { number: returned[1] } };
    const customerCancel = /^Cancelled by customer: (.+)$/s.exec(value);
    if (customerCancel !== null) return { kind: "text", text: customerCancel[1] as string };

    if (CODE_LIKE.test(value)) return { kind: "unknown", code: value };
    return typedByPerson ? { kind: "text", text: value } : { kind: "unknown", code: value };
}
