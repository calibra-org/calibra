import { BaseTransformer } from "@adonisjs/core/transformers";

import { DELIVERY_SLOT_TIMEZONE, type SlotDayView } from "#services/delivery_slots/calendar";

export interface DeliverySlotCalendarView {
    shippingZoneMethodId: number | null;
    enabled: boolean;
    days: SlotDayView[];
    selectedDate: string | null;
    selectedWindowId: number | null;
}

/** Serialize one calendar day (shared with the PDP shipping estimate's earliest-slot hint). */
export function serializeSlotDay(day: SlotDayView) {
    return {
        date: day.date,
        weekday: day.weekday,
        available: day.available,
        reason: day.reason,
        surcharge: day.surcharge,
        windows: day.windows.map((window) => ({
            id: window.id,
            starts_at: window.startsAt,
            ends_at: window.endsAt,
            available: window.available,
            reason: window.reason,
            capacity: window.capacity,
            remaining: window.remaining,
            surcharge: window.surcharge,
            total_surcharge: window.totalSurcharge,
        })),
    };
}

/**
 * `GET /api/v1/cart/delivery-slots` payload: the selected method's bookable calendar (dates are
 * Tehran calendar days in `YYYY-MM-DD`; the storefront renders them in Jalali for Persian) plus the
 * cart's current pick. Money stays in minor units.
 */
export default class DeliverySlotCalendarTransformer extends BaseTransformer<DeliverySlotCalendarView> {
    toObject() {
        const view = this.resource;
        return {
            shipping_zone_method_id: view.shippingZoneMethodId,
            enabled: view.enabled,
            timezone: DELIVERY_SLOT_TIMEZONE,
            days: view.days.map(serializeSlotDay),
            selected:
                view.selectedDate !== null && view.selectedWindowId !== null
                    ? { date: view.selectedDate, window_id: view.selectedWindowId }
                    : null,
        };
    }
}
