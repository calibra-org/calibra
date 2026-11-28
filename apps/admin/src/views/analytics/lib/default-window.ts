import { getDateLib, toGregorianISO } from "#/components/ui/date-picker/date-lib";
import type { Calendar } from "#/components/ui/date-picker/types";

/** The store's business day runs on Tehran time, whatever timezone the operator's browser is in. */
export const STORE_TIME_ZONE = "Asia/Tehran";

/** Same upper-bound shape the date-picker → wire adapter emits, so a picked range and the default compare equal. */
const END_OF_DAY_SUFFIX = "T23:59:59.999Z";

/** Today's calendar day in `timeZone`, as a local-midnight `Date` (the date-picker libs read local components). */
export function todayIn(timeZone: string, now: Date): Date {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "numeric",
        day: "numeric",
    }).formatToParts(now);
    const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
    return new Date(get("year"), get("month") - 1, get("day"));
}

/**
 * Default analytics window: month-to-date in the operator's calendar. Under `jalali` the start is the
 * 1st of the current Jalali month (1 Azar, not the Gregorian 1st that lands on ~10 Azar), and "today"
 * is resolved in Tehran so the window doesn't still show last month between 00:00 and 03:30 on the
 * 1st. `to` is the end of today rather than `now`, so the query key — and the persisted cache entry —
 * stays stable for the whole day instead of changing on every mount.
 */
export function monthToDate(calendar: Calendar, now: Date = new Date()): { from: string; to: string } {
    const today = todayIn(STORE_TIME_ZONE, now);
    const start = getDateLib(calendar).startOfMonth(today);
    return { from: toGregorianISO(start), to: `${toGregorianISO(today)}${END_OF_DAY_SUFFIX}` };
}
