import { isPaymentReceived, type OrderPaymentStatus } from "#/lib/payment-status";
import type { OrderStatus } from "#/lib/types";

/**
 * Allowed `(from, to)` transitions, mirroring `apps/api/app/enums/order_status.ts` ORDER_TRANSITIONS.
 * Kept duplicated client-side so the status dropdown can grey out illegal targets without a network
 * round-trip. The api remains authoritative — illegal POSTs still 422 — so drift between the two
 * shows up as a UX regression (greyed when it shouldn't be) rather than data corruption.
 */
const TRANSITION_TABLE: Record<OrderStatus, OrderStatus[]> = {
    draft: ["pending", "cancelled"],
    pending: ["on_hold", "processing", "failed", "cancelled"],
    on_hold: ["processing", "cancelled", "failed"],
    processing: ["completed", "cancelled", "refunded"],
    completed: ["refunded"],
    failed: ["pending"],
    cancelled: [],
    refunded: [],
};

/** Returns the set of statuses an operator can move the given order to. Excludes `to === from`. */
export function legalNextStatuses(current: OrderStatus): OrderStatus[] {
    return TRANSITION_TABLE[current] ?? [];
}

/** True when the operator can shift from `from` to `to` via the state machine. */
export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
    return TRANSITION_TABLE[from]?.includes(to) ?? false;
}

/**
 * The statuses the free status endpoint still accepts for this order: the state machine's edges minus
 * the ones the named actions own (`docs/detail-pages.md` §3.6 (2)). An unpaid order never goes to
 * processing (mark-paid does that), nothing goes to refunded (a refund does), and a paid order is never
 * cancelled outright (it is refunded first).
 */
export function adminStatusTargets(current: OrderStatus, paymentStatus: OrderPaymentStatus): OrderStatus[] {
    const paid = isPaymentReceived(paymentStatus);
    return legalNextStatuses(current).filter((status) => {
        if (status === "refunded") return false;
        if (status === "processing" && !paid) return false;
        if (status === "cancelled" && paid) return false;
        return true;
    });
}
