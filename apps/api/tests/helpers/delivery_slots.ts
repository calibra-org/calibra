import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import DeliverySlotConfig from "#models/delivery_slot_config";
import DeliverySlotWindow from "#models/delivery_slot_window";
import ShippingMethod from "#models/shipping_method";
import ShippingZoneMethod from "#models/shipping_zone_method";
import { deliverySlotClock } from "#services/delivery_slots/delivery_slot_service";

/** A Tehran wall-clock instant (Iran is a fixed UTC+03:30). */
export function tehran(iso: string): DateTime {
    return DateTime.fromISO(iso, { zone: "Asia/Tehran" });
}

/**
 * Pin the delivery-slot clock for the rest of a test (the HTTP server runs in-process). Returns the
 * restore function — hand it to `group.each.teardown` or call it at the end.
 */
export function pinSlotClock(instant: DateTime): () => void {
    const original = deliverySlotClock.now;
    deliverySlotClock.now = () => instant;
    return () => {
        deliverySlotClock.now = original;
    };
}

/** Wipe the slot tables (their FKs cascade into carts/orders, so run this before building fixtures). */
export async function truncateDeliverySlots(): Promise<void> {
    await db.rawQuery(`TRUNCATE TABLE "delivery_slot_windows", "delivery_slot_configs" RESTART IDENTITY CASCADE`);
}

/** Put an existing order on a slot with the given status (a booking that does or does not hold capacity). */
export async function bookSlot(orderId: number, status: string, date: string, windowId: number): Promise<void> {
    const window = await DeliverySlotWindow.findOrFail(windowId);
    await db.from("orders").where("id", orderId).update({
        status,
        delivery_slot_date: date,
        delivery_slot_window_id: windowId,
        delivery_slot_starts_at: window.startsAt,
        delivery_slot_ends_at: window.endsAt,
    });
}

export interface SlotFixture {
    config: DeliverySlotConfig;
    windows: DeliverySlotWindow[];
}

/**
 * Give the shipping method behind `rateId` (a `shipping_zone_methods.id`) a delivery calendar:
 * every day, no lead time, 7 days ahead, three windows (the middle one capped at `capacity`, the
 * evening one with a surcharge). Overrides patch the calendar rules.
 */
export async function configureSlotsForRate(
    rateId: number,
    overrides: Partial<{
        deliveryDays: number[];
        leadTimeMinutes: number;
        sameDayCutoff: string | null;
        daysAhead: number;
        daySurcharges: Record<string, number>;
        closedDates: string[];
        capacity: number;
        eveningSurcharge: number;
    }> = {},
): Promise<SlotFixture> {
    const rate = await ShippingZoneMethod.findOrFail(rateId);
    const methodId = Number(rate.methodId);
    /** Only `scheduled` methods offer time slots. */
    await ShippingMethod.query().where("id", methodId).update({ deliveryMode: "scheduled" });
    await cache.clear();
    const config = await DeliverySlotConfig.create({
        shippingMethodId: methodId,
        enabled: true,
        deliveryDays: overrides.deliveryDays ?? [1, 2, 3, 4, 5, 6, 7],
        leadTimeMinutes: overrides.leadTimeMinutes ?? 0,
        sameDayCutoff: overrides.sameDayCutoff ?? null,
        daysAhead: overrides.daysAhead ?? 7,
        daySurcharges: overrides.daySurcharges ?? {},
        closedDates: overrides.closedDates ?? [],
    });
    const windows = await DeliverySlotWindow.createMany([
        { shippingMethodId: methodId, startsAt: "09:00", endsAt: "13:00", capacity: null, surcharge: 0, position: 0 },
        {
            shippingMethodId: methodId,
            startsAt: "13:00",
            endsAt: "17:00",
            capacity: overrides.capacity ?? 2,
            surcharge: 0,
            position: 1,
        },
        {
            shippingMethodId: methodId,
            startsAt: "17:00",
            endsAt: "22:00",
            capacity: null,
            surcharge: overrides.eveningSurcharge ?? 150_000,
            position: 2,
        },
    ]);
    return { config, windows };
}
