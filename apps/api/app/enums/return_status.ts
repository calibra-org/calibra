/**
 * Return request status. `requested → approved | rejected | cancelled`, `approved → received`,
 * `received → refunded`. Mirrored by the `return_requests_status_check` constraint.
 */
export enum ReturnStatus {
    Requested = "requested",
    Approved = "approved",
    Rejected = "rejected",
    Received = "received",
    Refunded = "refunded",
    Cancelled = "cancelled",
}

export const RETURN_STATUS_VALUES = [
    ReturnStatus.Requested,
    ReturnStatus.Approved,
    ReturnStatus.Rejected,
    ReturnStatus.Received,
    ReturnStatus.Refunded,
    ReturnStatus.Cancelled,
] as const;

/** Statuses that still hold the returned units (they count against what can be returned again). */
export const ACTIVE_RETURN_STATUSES: readonly ReturnStatus[] = [
    ReturnStatus.Requested,
    ReturnStatus.Approved,
    ReturnStatus.Received,
    ReturnStatus.Refunded,
];

/** Legal `(from → to)` moves; anything else is a 422 `E_RETURN_ILLEGAL_TRANSITION`. */
export const RETURN_TRANSITIONS: Readonly<Record<ReturnStatus, readonly ReturnStatus[]>> = {
    [ReturnStatus.Requested]: [ReturnStatus.Approved, ReturnStatus.Rejected, ReturnStatus.Cancelled],
    [ReturnStatus.Approved]: [ReturnStatus.Received],
    [ReturnStatus.Received]: [ReturnStatus.Refunded],
    [ReturnStatus.Rejected]: [],
    [ReturnStatus.Refunded]: [],
    [ReturnStatus.Cancelled]: [],
};

export function canReturnTransition(from: ReturnStatus, to: ReturnStatus): boolean {
    return RETURN_TRANSITIONS[from]?.includes(to) ?? false;
}

/** Why the shopper is sending items back. */
export const RETURN_REASONS = ["damaged", "wrong_item", "not_as_described", "defective", "changed_mind", "other"] as const;

export type ReturnReason = (typeof RETURN_REASONS)[number];
