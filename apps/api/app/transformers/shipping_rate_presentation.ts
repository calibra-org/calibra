import type { RatePresentation } from "#services/shipping_rate_service";

/**
 * The shopper-facing fields every shipping rate carries on the wire (cart `shipping_rates`, the
 * storefront shipping estimate): the localized title + description (never a raw method type), the
 * delivery mode, who delivers, and — for carrier and pickup methods — the dispatch day and the
 * estimated delivery range as `YYYY-MM-DD` Tehran days, so the UI only formats them.
 */
export function serializeRatePresentation(presentation: RatePresentation) {
    const estimate = presentation.estimate;
    return {
        title: presentation.title,
        description: presentation.description,
        delivery_mode: presentation.deliveryMode,
        carrier: presentation.carrier,
        dispatch_date: estimate?.dispatchDate ?? null,
        estimated_delivery: estimate && estimate.from && estimate.to ? { from: estimate.from, to: estimate.to } : null,
    };
}
