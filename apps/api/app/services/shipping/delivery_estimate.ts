import { DateTime } from "luxon";

import { DELIVERY_SLOT_TIMEZONE, parseClock } from "#services/delivery_slots/calendar";
import type { DeliveryMode } from "#services/shipping/carriers";

/**
 * The shop's dispatch calendar: the weekdays it packs and hands parcels over (Luxon numbering,
 * 1 = Monday … 7 = Sunday) and its holidays (`YYYY-MM-DD`, Tehran calendar days — Nowruz, official
 * holidays, closures). Iranian week by default: Saturday–Thursday, Friday off.
 */
export interface ShopCalendar {
    workingDays: number[];
    holidays: string[];
}

/** Saturday … Thursday. */
export const DEFAULT_WORKING_DAYS: readonly number[] = [6, 7, 1, 2, 3, 4];

/** Carriers do not deliver on Friday, the Iranian weekend. */
const CARRIER_DAY_OFF = 5;

/** Longest stretch searched for the next business day, so a calendar with every day closed cannot spin. */
const MAX_SCAN_DAYS = 400;

/** The inputs of one method's estimate (the zone's transit override already applied). */
export interface EstimateRules {
    mode: DeliveryMode;
    /** Business days of preparation before the parcel leaves the shop (0 = ships the day it is accepted). */
    handlingDays: number;
    /** `HH:MM` Tehran time; an order after it is accepted the next business day. `null` = any time today. */
    dispatchCutoff: string | null;
    transitMinDays: number | null;
    transitMaxDays: number | null;
}

/**
 * What the storefront prints for a rate — all `YYYY-MM-DD` Tehran calendar days, so the UI only
 * formats them (Jalali in Persian):
 * - `dispatchDate`: the day the order leaves the shop (for pickup: the day it is ready to collect);
 * - `from` / `to`: the estimated delivery range (equal to `dispatchDate` for pickup, `null` when the
 *   method has no transit time configured).
 */
export interface DeliveryEstimate {
    dispatchDate: string;
    from: string | null;
    to: string | null;
}

/** Working days the calendar actually uses: the configured ones, or the default week when none are valid. */
export function effectiveWorkingDays(calendar: ShopCalendar): Set<number> {
    const days = calendar.workingDays.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7);
    return new Set(days.length > 0 ? days : DEFAULT_WORKING_DAYS);
}

function nextMatching(from: DateTime, matches: (day: DateTime) => boolean): DateTime {
    let day = from;
    for (let i = 0; i < MAX_SCAN_DAYS; i += 1) {
        day = day.plus({ days: 1 });
        if (matches(day)) return day;
    }
    return day;
}

function advance(from: DateTime, steps: number, matches: (day: DateTime) => boolean): DateTime {
    let day = from;
    for (let i = 0; i < steps; i += 1) day = nextMatching(day, matches);
    return day;
}

/**
 * Compute a method's dispatch day and delivery range at `now`. Pure (the caller supplies the clock
 * and the shop calendar) so the rules are unit-testable:
 *
 * 1. The order is **accepted** today when today is a working day (not a holiday) and it is before the
 *    dispatch cutoff; otherwise on the next working day.
 * 2. It is **dispatched** `handlingDays` working days after acceptance (0 = the acceptance day).
 * 3. It is **delivered** `transitMin`–`transitMax` carrier business days after dispatch: every day but
 *    Friday and the shop's holidays (carriers run on Thursdays even when the shop is closed).
 *
 * Returns `null` for `scheduled` methods: the shopper books an exact slot there instead.
 */
export function computeDeliveryEstimate(rules: EstimateRules, calendar: ShopCalendar, now: DateTime): DeliveryEstimate | null {
    if (rules.mode === "scheduled") return null;
    const local = now.setZone(DELIVERY_SLOT_TIMEZONE);
    const today = local.startOf("day");
    const holidays = new Set(calendar.holidays);
    const workingDays = effectiveWorkingDays(calendar);
    const isWorking = (day: DateTime) => workingDays.has(day.weekday) && !holidays.has(day.toISODate() as string);
    const isTransit = (day: DateTime) => day.weekday !== CARRIER_DAY_OFF && !holidays.has(day.toISODate() as string);

    const cutoff = parseClock(rules.dispatchCutoff);
    const nowMinutes = local.hour * 60 + local.minute;
    const acceptedToday = isWorking(today) && (cutoff === null || nowMinutes < cutoff);
    const accepted = acceptedToday ? today : nextMatching(today, isWorking);
    const dispatch = advance(accepted, Math.max(0, Math.trunc(rules.handlingDays)), isWorking);
    const dispatchDate = dispatch.toISODate() as string;

    if (rules.mode === "pickup") return { dispatchDate, from: dispatchDate, to: dispatchDate };
    if (rules.transitMinDays === null && rules.transitMaxDays === null) return { dispatchDate, from: null, to: null };

    const min = Math.max(0, rules.transitMinDays ?? rules.transitMaxDays ?? 0);
    const max = Math.max(min, rules.transitMaxDays ?? min);
    return {
        dispatchDate,
        from: advance(dispatch, min, isTransit).toISODate() as string,
        to: advance(dispatch, max, isTransit).toISODate() as string,
    };
}
