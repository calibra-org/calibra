import { formatDeliveryDay, formatDeliveryRange } from "@calibra/shared/delivery-estimate";

/** The delivery fields every shipping rate carries (cart `shipping_rates`, the shipping estimate). */
export interface RateDelivery {
    delivery_mode: "scheduled" | "carrier" | "pickup";
    dispatch_date: string | null;
    estimated_delivery: { from: string; to: string } | null;
}

/**
 * What a shipping option promises, ready for the template's copy:
 * - `range` — a carrier with an estimate: ships `dispatch`, arrives `range` («۱۳ تا ۱۶ آذر»);
 * - `dispatch` — a carrier without a transit time: only the ship day is known;
 * - `ready` — pickup: ready to collect on `dispatch`;
 * - `scheduled` — the shopper books a day + time window below;
 * - `none` — nothing to promise.
 * Dates come from the API (Tehran days); this only formats them (Jalali in Persian).
 */
export type DeliveryPromise =
    | { kind: "range"; dispatch: string; range: string }
    | { kind: "dispatch"; dispatch: string }
    | { kind: "ready"; dispatch: string }
    | { kind: "scheduled" }
    | { kind: "none" };

export function deliveryPromise(rate: RateDelivery, locale: string): DeliveryPromise {
    if (rate.delivery_mode === "scheduled") return { kind: "scheduled" };
    if (!rate.dispatch_date) return { kind: "none" };
    const dispatch = formatDeliveryDay(rate.dispatch_date, locale);
    if (rate.delivery_mode === "pickup") return { kind: "ready", dispatch };
    if (!rate.estimated_delivery) return { kind: "dispatch", dispatch };
    return {
        kind: "range",
        dispatch,
        range: formatDeliveryRange(rate.estimated_delivery.from, rate.estimated_delivery.to, locale),
    };
}

/** The quickest estimated delivery among `rates` (earliest `from`, then earliest `to`), with who delivers it. */
export function fastestEstimate<T extends RateDelivery & { carrier?: { code: string; name: string } | null }>(
    rates: readonly T[],
): { from: string; to: string; carrier: { code: string; name: string } | null } | null {
    let best: { from: string; to: string; carrier: { code: string; name: string } | null } | null = null;
    for (const rate of rates) {
        const range = rate.estimated_delivery;
        if (rate.delivery_mode !== "carrier" || !range) continue;
        if (!best || range.from < best.from || (range.from === best.from && range.to < best.to)) {
            best = { from: range.from, to: range.to, carrier: rate.carrier ?? null };
        }
    }
    return best;
}

/** A rate is "free" only when the API prices it at exactly zero. */
export function isFreeRate(total: number): boolean {
    return total === 0;
}
