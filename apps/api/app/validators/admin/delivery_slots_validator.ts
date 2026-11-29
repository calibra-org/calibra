import vine from "@vinejs/vine";

import { MAX_DAYS_AHEAD } from "#services/delivery_slots/calendar";

const clock = vine
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** Same as `clock`, but also accepts `24:00` as the end of the day. */
const endClock = vine
    .string()
    .trim()
    .regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/);

const money = vine.number().withoutDecimals().min(0).max(1_000_000_000_000);

/**
 * `PUT /api/v1/admin/shipping-methods/:id/delivery-slots` — the method's whole delivery calendar
 * in one document. `windows` replaces the set in the order given (that order is the drag-and-drop
 * order shoppers see); a window with an `id` is updated in place so orders and carts that point at
 * it keep their link, one without is created, and stored windows left out are deleted.
 * Cross-field rules (start before end, no overlaps, at least one window when enabled) run in the
 * controller.
 */
export const adminDeliverySlotsUpdateValidator = vine.compile(
    vine.object({
        enabled: vine.boolean(),
        delivery_days: vine.array(vine.number().withoutDecimals().min(1).max(7)).maxLength(7).distinct(),
        lead_time_minutes: vine.number().withoutDecimals().min(0).max(10_080),
        same_day_cutoff: clock.clone().nullable(),
        days_ahead: vine.number().withoutDecimals().min(1).max(MAX_DAYS_AHEAD),
        day_surcharges: vine.record(money.clone()),
        closed_dates: vine
            .array(
                vine
                    .string()
                    .trim()
                    .regex(/^\d{4}-\d{2}-\d{2}$/),
            )
            .maxLength(366)
            .distinct(),
        windows: vine
            .array(
                vine.object({
                    id: vine.number().positive().optional().nullable(),
                    starts_at: clock.clone(),
                    ends_at: endClock.clone(),
                    capacity: vine.number().withoutDecimals().min(1).max(100_000).optional().nullable(),
                    surcharge: money.clone().optional(),
                }),
            )
            .maxLength(24),
    }),
);

export type AdminDeliverySlotsPayload = Awaited<ReturnType<typeof adminDeliverySlotsUpdateValidator.validate>>;
