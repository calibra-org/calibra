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

/** The record page's next step for a return (`docs/detail-pages.md` §4.B): the callout and the header primary. */
export interface ReturnNextStep {
    /** Message key under `Returns.stepCallout` for the callout sentence. */
    key: "requested" | "approved" | "received" | "refunded" | "rejected" | "cancelled";
    tone: "info" | "success" | "warning" | "danger" | "neutral";
    /** The header primary, or `null` on a final state. */
    primary: "approve" | "receive" | "refund" | null;
    /** The outline beside it (a request can also be rejected). */
    secondary: "reject" | null;
}

/** One row per state of `RETURN_TRANSITIONS`; terminal states have no primary. */
export function returnNextStep(status: string): ReturnNextStep {
    switch (status) {
        case "requested":
            return { key: "requested", tone: "warning", primary: "approve", secondary: "reject" };
        case "approved":
            return { key: "approved", tone: "info", primary: "receive", secondary: null };
        case "received":
            return { key: "received", tone: "info", primary: "refund", secondary: null };
        case "refunded":
            return { key: "refunded", tone: "success", primary: null, secondary: null };
        case "rejected":
            return { key: "rejected", tone: "danger", primary: null, secondary: null };
        default:
            return { key: "cancelled", tone: "neutral", primary: null, secondary: null };
    }
}
