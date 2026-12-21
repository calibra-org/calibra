import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import DeliverySlotConfig from "#models/delivery_slot_config";
import DeliverySlotWindow from "#models/delivery_slot_window";
import ShippingMethod from "#models/shipping_method";
import ShippingZoneMethod from "#models/shipping_zone_method";
import {
    buildSlotCalendar,
    DELIVERY_SLOT_TIMEZONE,
    findSlot,
    type SlotCalendarRules,
    type SlotDayView,
    type SlotUnavailableReason,
    type SlotUsage,
    type SlotWindowRule,
    type SlotWindowView,
    usageKey,
} from "#services/delivery_slots/calendar";
import { currentTrx } from "#services/tenant_context";

/**
 * Injectable clock. Production reads the wall clock; specs pin it (`deliverySlotClock.now = …`) so
 * cutoff / lead-time cases are deterministic regardless of when the suite runs.
 */
export const deliverySlotClock: { now: () => DateTime } = {
    now: () => DateTime.now(),
};

/** Order statuses that do NOT hold a slot: never placed, or will not be delivered. */
const NON_HOLDING_STATUSES = [OrderStatus.Draft, OrderStatus.Cancelled, OrderStatus.Failed, OrderStatus.Refunded];

/** A method's calendar rules + windows, or `null` when the method has no (enabled) time slots. */
export interface MethodSlots {
    methodId: number;
    config: DeliverySlotConfig;
    rules: SlotCalendarRules;
    windows: SlotWindowRule[];
}

export interface SelectedSlot {
    date: string;
    windowId: number;
    startsAt: string;
    endsAt: string;
    /** Day + window surcharge in Rial minor units. */
    surcharge: number;
}

export type SlotCheck =
    | { ok: true; slot: SelectedSlot; day: SlotDayView; window: SlotWindowView }
    | { ok: false; reason: SlotUnavailableReason };

function asNumberArray(raw: unknown): number[] {
    const list = typeof raw === "string" ? safeJson(raw) : raw;
    return Array.isArray(list) ? list.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7) : [];
}

function asStringArray(raw: unknown): string[] {
    const list = typeof raw === "string" ? safeJson(raw) : raw;
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
}

function asSurchargeMap(raw: unknown): Record<string, number> {
    const map = typeof raw === "string" ? safeJson(raw) : raw;
    if (!map || typeof map !== "object" || Array.isArray(map)) return {};
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(map as Record<string, unknown>)) {
        const n = Number(value);
        if (Number.isFinite(n) && n > 0) out[key] = Math.round(n);
    }
    return out;
}

function safeJson(raw: string): unknown {
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

/** Calendar rules of a stored config row. */
export function rulesOf(config: DeliverySlotConfig): SlotCalendarRules {
    return {
        deliveryDays: asNumberArray(config.deliveryDays),
        leadTimeMinutes: Number(config.leadTimeMinutes ?? 0),
        sameDayCutoff: config.sameDayCutoff ?? null,
        daysAhead: Number(config.daysAhead ?? 7),
        daySurcharges: asSurchargeMap(config.daySurcharges),
        closedDates: asStringArray(config.closedDates),
    };
}

export function windowRuleOf(row: DeliverySlotWindow): SlotWindowRule {
    return {
        id: Number(row.id),
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        capacity: row.capacity === null ? null : Number(row.capacity),
        surcharge: Number(row.surcharge ?? 0),
    };
}

/**
 * Delivery time slots: the merchant's calendar per shipping method, live availability (cutoff and
 * lead time in Tehran time, capacity counted from placed orders, closed dates) and the checks the
 * cart and checkout run before accepting a slot. Availability is never cached — capacity changes
 * with every order.
 */
export const deliverySlotService = {
    /** Shipping method behind a cart's `shipping_zone_methods` row. */
    async methodIdForRate(shippingZoneMethodId: number): Promise<number | null> {
        const row = await ShippingZoneMethod.find(shippingZoneMethodId);
        return row ? Number(row.methodId) : null;
    },

    /**
     * The method's enabled slot setup with at least one window, else `null`. Only `scheduled` methods
     * book time slots — a carrier or pickup method keeps its calendar stored but never offers it.
     */
    async loadMethodSlots(methodId: number): Promise<MethodSlots | null> {
        const method = await ShippingMethod.find(methodId);
        if (!method || method.deliveryMode !== "scheduled") return null;
        const config = await DeliverySlotConfig.query().where("shipping_method_id", methodId).first();
        if (!config || !config.enabled) return null;
        const rows = await DeliverySlotWindow.query()
            .where("shipping_method_id", methodId)
            .orderBy("position", "asc")
            .orderBy("id", "asc");
        if (rows.length === 0) return null;
        return { methodId, config, rules: rulesOf(config), windows: rows.map(windowRuleOf) };
    },

    /**
     * Bookings per (date, window) across the calendar's span, counting every order that still
     * holds its slot (placed, awaiting payment, on hold, processing, completed). Runs on the request
     * transaction so a submit that just locked the window sees its own writes.
     */
    async usageFor(windowIds: number[], from: string, to: string): Promise<SlotUsage> {
        const usage: SlotUsage = new Map();
        if (windowIds.length === 0) return usage;
        const rows = (await currentTrx()
            // oxlint-disable-next-line raayti/orders-listed-scope -- counts booked delivery slots; a document order never has one
            .from("orders")
            .whereIn("delivery_slot_window_id", windowIds)
            .whereBetween("delivery_slot_date", [from, to])
            .whereNotIn("status", NON_HOLDING_STATUSES)
            .whereNull("deleted_at")
            .select(db.raw("to_char(delivery_slot_date, 'YYYY-MM-DD') as day"), "delivery_slot_window_id as window_id")
            .count("* as total")
            .groupBy("delivery_slot_date", "delivery_slot_window_id")) as Array<{
            day: string;
            window_id: number | string;
            total: number | string;
        }>;
        for (const row of rows) usage.set(usageKey(row.day, Number(row.window_id)), Number(row.total));
        return usage;
    },

    /** The bookable calendar of a method (empty when the method has no slots). */
    async calendar(slots: MethodSlots, now: DateTime = deliverySlotClock.now()): Promise<SlotDayView[]> {
        const today = now.setZone(DELIVERY_SLOT_TIMEZONE).startOf("day");
        const span = Math.max(1, slots.rules.daysAhead);
        const from = today.toISODate() as string;
        const to = today.plus({ days: span - 1 }).toISODate() as string;
        const usage = await this.usageFor(
            slots.windows.map((w) => w.id),
            from,
            to,
        );
        return buildSlotCalendar(slots.rules, slots.windows, usage, now);
    },

    /**
     * Is (`date`, `windowId`) bookable for this method right now? With `lock`, the window row is
     * locked `FOR UPDATE` first, so two submits racing for the last seat serialize and the loser
     * sees `full`.
     */
    async check(slots: MethodSlots, date: string, windowId: number, opts: { lock?: boolean } = {}): Promise<SlotCheck> {
        const window = slots.windows.find((w) => w.id === windowId);
        if (!window) return { ok: false, reason: "closed" };
        if (opts.lock) {
            await currentTrx().from("delivery_slot_windows").where("id", windowId).forUpdate().first();
        }
        const days = await this.calendar(slots);
        const found = findSlot(days, date, windowId);
        if (!found) return { ok: false, reason: "closed" };
        if (!found.window.available) return { ok: false, reason: found.window.reason ?? "closed" };
        return {
            ok: true,
            day: found.day,
            window: found.window,
            slot: {
                date,
                windowId,
                startsAt: found.window.startsAt,
                endsAt: found.window.endsAt,
                surcharge: found.window.totalSurcharge,
            },
        };
    },

    /**
     * Price a slot without checking availability (used to keep cart / draft totals in step with the
     * stored pick). `null` when the window no longer belongs to the method.
     */
    priceSlot(slots: MethodSlots, date: string, windowId: number): SelectedSlot | null {
        const window = slots.windows.find((w) => w.id === windowId);
        if (!window) return null;
        const day = DateTime.fromISO(date, { zone: DELIVERY_SLOT_TIMEZONE });
        if (!day.isValid) return null;
        const dayExtra = slots.rules.daySurcharges[String(day.weekday)] ?? 0;
        return { date, windowId, startsAt: window.startsAt, endsAt: window.endsAt, surcharge: dayExtra + window.surcharge };
    },
};
