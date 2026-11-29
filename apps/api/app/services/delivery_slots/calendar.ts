import { DateTime } from "luxon";

/**
 * Delivery dates and clock times are Iranian wall time. Iran has a fixed UTC+03:30 with no DST
 * since 2022; the IANA zone is kept (like quiet hours) so a stale ICU shows up in tests.
 */
export const DELIVERY_SLOT_TIMEZONE = "Asia/Tehran";

/** Upper bound for `days_ahead`, so one calendar request never scans more than a month. */
export const MAX_DAYS_AHEAD = 30;

/**
 * Why a day or a window cannot be booked:
 * - `closed` — the date is on the shop's closed list (holiday);
 * - `no_delivery` — the method does not deliver on that weekday;
 * - `cutoff` — today's same-day cutoff has passed;
 * - `too_soon` — the window starts before now + lead time (also covers windows already over);
 * - `full` — the window reached its capacity.
 */
export type SlotUnavailableReason = "closed" | "no_delivery" | "cutoff" | "too_soon" | "full";

/** The calendar rules of one shipping method, as stored on `delivery_slot_configs`. */
export interface SlotCalendarRules {
    /** Luxon weekdays (1 = Monday … 7 = Sunday) the method delivers on. */
    deliveryDays: number[];
    leadTimeMinutes: number;
    /** `HH:MM`; after this time today is no longer offered. `null` = lead time alone decides. */
    sameDayCutoff: string | null;
    daysAhead: number;
    /** Weekday (as a string key) → surcharge in Rial minor units. */
    daySurcharges: Record<string, number>;
    /** `YYYY-MM-DD` dates the shop does not deliver on. */
    closedDates: string[];
}

export interface SlotWindowRule {
    id: number;
    startsAt: string;
    endsAt: string;
    capacity: number | null;
    surcharge: number;
}

export interface SlotWindowView {
    id: number;
    startsAt: string;
    endsAt: string;
    available: boolean;
    reason: SlotUnavailableReason | null;
    capacity: number | null;
    /** Bookings left, `null` when the window is uncapped. */
    remaining: number | null;
    /** The window's own surcharge. */
    surcharge: number;
    /** Day + window surcharge — what choosing this slot adds to shipping. */
    totalSurcharge: number;
}

export interface SlotDayView {
    date: string;
    weekday: number;
    available: boolean;
    reason: SlotUnavailableReason | null;
    /** The weekday surcharge for this date. */
    surcharge: number;
    windows: SlotWindowView[];
}

/** Bookings per `date|windowId`. */
export type SlotUsage = Map<string, number>;

export function usageKey(date: string, windowId: number): string {
    return `${date}|${windowId}`;
}

/** `HH:MM` → minutes after midnight, or `null` for anything else. */
export function parseClock(value: string | null | undefined): number | null {
    if (!value) return null;
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
}

function daySurcharge(rules: SlotCalendarRules, weekday: number): number {
    const raw = rules.daySurcharges[String(weekday)];
    const value = typeof raw === "number" ? raw : Number(raw ?? 0);
    return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/**
 * Build the bookable calendar: one entry per date from today (Tehran) for `daysAhead` days, every
 * window marked available or not with the reason. Pure — the caller supplies `now` and the
 * per-window usage, so the rules are unit-testable without a database or a real clock.
 */
export function buildSlotCalendar(
    rules: SlotCalendarRules,
    windows: SlotWindowRule[],
    usage: SlotUsage,
    now: DateTime,
): SlotDayView[] {
    const local = now.setZone(DELIVERY_SLOT_TIMEZONE);
    const today = local.startOf("day");
    const earliest = local.plus({ minutes: Math.max(0, rules.leadTimeMinutes) });
    const cutoff = parseClock(rules.sameDayCutoff);
    const nowMinutes = local.hour * 60 + local.minute;
    const closed = new Set(rules.closedDates);
    const deliveryDays = new Set(rules.deliveryDays);
    const span = Math.min(Math.max(1, rules.daysAhead), MAX_DAYS_AHEAD);

    const days: SlotDayView[] = [];
    for (let offset = 0; offset < span; offset += 1) {
        const day = today.plus({ days: offset });
        const date = day.toISODate() as string;
        const weekday = day.weekday;
        const surchargeForDay = daySurcharge(rules, weekday);

        let dayReason: SlotUnavailableReason | null = null;
        if (closed.has(date)) dayReason = "closed";
        else if (!deliveryDays.has(weekday)) dayReason = "no_delivery";
        else if (offset === 0 && cutoff !== null && nowMinutes >= cutoff) dayReason = "cutoff";

        const views: SlotWindowView[] = windows.map((window) => {
            const used = usage.get(usageKey(date, window.id)) ?? 0;
            const remaining = window.capacity === null ? null : Math.max(0, window.capacity - used);
            let reason: SlotUnavailableReason | null = dayReason;
            if (reason === null) {
                const start = parseClock(window.startsAt) ?? 0;
                const startsAt = day.plus({ minutes: start });
                if (startsAt < earliest) reason = "too_soon";
                else if (remaining !== null && remaining <= 0) reason = "full";
            }
            return {
                id: window.id,
                startsAt: window.startsAt,
                endsAt: window.endsAt,
                available: reason === null,
                reason,
                capacity: window.capacity,
                remaining,
                surcharge: window.surcharge,
                totalSurcharge: surchargeForDay + window.surcharge,
            };
        });

        const available = views.some((view) => view.available);
        if (!available && dayReason === null) {
            dayReason = views.length > 0 && views.every((view) => view.reason === "full") ? "full" : "cutoff";
            if (views.length === 0) dayReason = "closed";
        }
        days.push({ date, weekday, available, reason: available ? null : dayReason, surcharge: surchargeForDay, windows: views });
    }
    return days;
}

/** Look one slot up in a built calendar. */
export function findSlot(
    days: SlotDayView[],
    date: string,
    windowId: number,
): { day: SlotDayView; window: SlotWindowView } | null {
    const day = days.find((entry) => entry.date === date);
    if (!day) return null;
    const window = day.windows.find((entry) => entry.id === windowId);
    return window ? { day, window } : null;
}
