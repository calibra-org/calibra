import type { StatusTone } from "#/components/StatusBadge";

/** Return request statuses as the API reports them. */
export type ReturnStatus = "requested" | "approved" | "rejected" | "received" | "refunded" | "cancelled";

export const RETURN_STATUS_TONE: Record<ReturnStatus, StatusTone> = {
    requested: "warning",
    approved: "info",
    received: "info",
    refunded: "success",
    rejected: "danger",
    cancelled: "neutral",
};

export function returnStatusTone(status: string): StatusTone {
    return RETURN_STATUS_TONE[status as ReturnStatus] ?? "neutral";
}

/**
 * The operator's next moves for a return, mirroring the API's transition table: a new request is
 * approved or rejected, an approved one is marked received, a received one is refunded. Terminal
 * statuses offer nothing.
 */
export function returnActionsFor(status: string): Array<"approve" | "reject" | "receive" | "refund"> {
    switch (status) {
        case "requested":
            return ["approve", "reject"];
        case "approved":
            return ["receive"];
        case "received":
            return ["refund"];
        default:
            return [];
    }
}

/** Sum of the per-item refund estimates (minor units) — what "Refund" will issue. */
export function returnRefundTotal(items: ReadonlyArray<{ refund_estimate: number }>): number {
    return items.reduce((sum, item) => sum + item.refund_estimate, 0);
}
