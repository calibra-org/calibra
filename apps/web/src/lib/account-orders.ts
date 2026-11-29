import type { Tone } from "#/components/ui/misc";

/**
 * The shopper's order tabs (Digikala's جاری / تحویل شده / مرجوع شده / لغو شده). The API owns the
 * mapping from statuses to tabs (`GET /account/orders?tab=` and `/account/orders/counts`); this
 * module only parses the URL and orders the strip.
 */
export const ORDER_TABS = ["current", "delivered", "returned", "cancelled"] as const;

export type OrderTab = (typeof ORDER_TABS)[number];

export type OrderTabCounts = Record<OrderTab, number>;

/** `?tab=` → a known tab, defaulting to `current`. */
export function parseOrderTab(raw: string | string[] | undefined): OrderTab {
    const value = Array.isArray(raw) ? raw[0] : raw;
    return (ORDER_TABS as readonly string[]).includes(value ?? "") ? (value as OrderTab) : "current";
}

/** `?page=` → a positive integer page, defaulting to 1. */
export function parsePage(raw: string | string[] | undefined): number {
    const value = Number(Array.isArray(raw) ? raw[0] : raw);
    return Number.isInteger(value) && value > 0 ? value : 1;
}

/** Return request statuses, in lifecycle order. */
export const RETURN_STATUSES = ["requested", "approved", "received", "refunded", "rejected", "cancelled"] as const;

export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export const RETURN_STATUS_TONE: Record<ReturnStatus, Tone> = {
    requested: "warning",
    approved: "info",
    received: "accent",
    refunded: "success",
    rejected: "danger",
    cancelled: "neutral",
};

/** Why a shopper sends items back — mirrors the API's `RETURN_REASONS`. */
export const RETURN_REASONS = ["damaged", "wrong_item", "not_as_described", "defective", "changed_mind", "other"] as const;

export type ReturnReason = (typeof RETURN_REASONS)[number];

/**
 * The happy-path steps a return goes through, with the step it has reached. A rejected or
 * cancelled request stops after "requested" and reports how it ended.
 */
export function returnProgress(status: ReturnStatus): {
    steps: ReturnStatus[];
    reached: number;
    ended: "rejected" | "cancelled" | null;
} {
    const steps: ReturnStatus[] = ["requested", "approved", "received", "refunded"];
    if (status === "rejected" || status === "cancelled") return { steps, reached: 0, ended: status };
    return { steps, reached: steps.indexOf(status), ended: null };
}

export interface ReturnSelection {
    lineId: number;
    quantity: number;
}

/**
 * Validate a return form before it goes out: at least one unit, and no line above what the API
 * says is still returnable. Returns the message key of the first problem, or null.
 */
export function validateReturnSelection(
    selection: ReturnSelection[],
    returnable: ReadonlyMap<number, number>,
): "noItems" | "tooMany" | null {
    const chosen = selection.filter((row) => row.quantity > 0);
    if (chosen.length === 0) return "noItems";
    if (chosen.some((row) => row.quantity > (returnable.get(row.lineId) ?? 0))) return "tooMany";
    return null;
}
