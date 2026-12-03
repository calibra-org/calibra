import type { CreateRefundInput, OrderRefundRow } from "#/lib/queries/orders";
import type { AdminOrderLineItem } from "#/lib/types";

/** One order line as the refund dialog offers it: how many can still go back and at what unit price. */
export interface RefundableLine {
    id: number;
    remaining: number;
    /** Refund value of one unit (the line total over its quantity, so discounts carry over). */
    unit: number;
}

/** Quantities already refunded per order line, from the order's refund rows. */
export function refundedQuantities(refunds: readonly OrderRefundRow[]): Map<number, number> {
    const out = new Map<number, number>();
    for (const refund of refunds) {
        for (const line of refund.line_items ?? []) {
            out.set(line.order_line_item_id, (out.get(line.order_line_item_id) ?? 0) + line.quantity);
        }
    }
    return out;
}

/** The lines that can still be refunded, each with its remaining quantity and unit value. */
export function refundableLines(lines: readonly AdminOrderLineItem[], refunds: readonly OrderRefundRow[]): RefundableLine[] {
    const done = refundedQuantities(refunds);
    return lines.map((line) => ({
        id: line.id,
        remaining: Math.max(0, line.quantity - (done.get(line.id) ?? 0)),
        unit: line.quantity > 0 ? Math.round(Number(line.total) / line.quantity) : Number(line.unitPrice),
    }));
}

export interface RefundDraft {
    /** Picked quantity per line id. */
    quantities: Record<number, number>;
    /** Money on top of the lines (shipping, a goodwill amount), minor units. */
    extra: number;
    restock: boolean;
    reason: string;
    /**
     * A fixed total for «لغو و بازگشت وجه»: exactly what is left, even when order-level discounts make
     * the lines worth more than that. Cleared as soon as the owner edits a quantity or the extra.
     */
    fixedTotal?: number;
}

export interface RefundPlan {
    /** Sum of the picked lines. */
    linesTotal: number;
    /** What the refund books: lines plus extra. */
    total: number;
    /** More than what is left to refund. */
    overCap: boolean;
    /** Nothing picked and no extra amount. */
    empty: boolean;
    /** The request body, or `null` while it cannot be sent. Always carries an explicit amount. */
    request: Omit<CreateRefundInput, "order_id"> | null;
}

/**
 * The refund dialog's arithmetic (`docs/detail-pages.md` §3.3 (5)): the running total of the picked
 * lines plus the extra amount, capped at what is still refundable. The request always names its amount
 * and, when lines are picked, the lines (with their value), so the API never infers either; restock
 * is sent only with lines, because an amount-only refund with restock would put every line back.
 */
export function refundPlan(lines: readonly RefundableLine[], draft: RefundDraft, refundable: number): RefundPlan {
    const picked = lines
        .map((line) => ({ line, quantity: Math.min(line.remaining, Math.max(0, Math.floor(draft.quantities[line.id] ?? 0))) }))
        .filter((entry) => entry.quantity > 0);
    const linesTotal = picked.reduce((sum, entry) => sum + entry.quantity * entry.line.unit, 0);
    const extra = Math.max(0, Math.floor(draft.extra));
    const total = draft.fixedTotal ?? linesTotal + extra;
    const overCap = total > refundable;
    const empty = total <= 0;
    const reason = draft.reason.trim();
    const request =
        overCap || empty
            ? null
            : {
                  amount_minor: total,
                  ...(picked.length > 0
                      ? {
                            line_items: picked.map((entry) => ({
                                order_line_item_id: entry.line.id,
                                quantity: entry.quantity,
                                refund_amount_minor: entry.quantity * entry.line.unit,
                            })),
                            restock_requested: draft.restock,
                        }
                      : { restock_requested: false }),
                  reason: reason === "" ? null : reason,
              };
    return { linesTotal, total, overCap, empty, request };
}

/**
 * «لغو و بازگشت وجه»: every remaining unit back with restock, and the rest of the refundable amount
 * (shipping, fees) as the extra, so the refund covers exactly what is left and the order ends refunded.
 */
export function fullRefundDraft(lines: readonly RefundableLine[], refundable: number): RefundDraft {
    const quantities: Record<number, number> = {};
    let linesTotal = 0;
    for (const line of lines) {
        quantities[line.id] = line.remaining;
        linesTotal += line.remaining * line.unit;
    }
    return { quantities, extra: Math.max(0, refundable - linesTotal), restock: true, reason: "", fixedTotal: refundable };
}
