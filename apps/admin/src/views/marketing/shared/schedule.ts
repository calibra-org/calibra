import { addDays, isoToWallTime, SHOP_TIME_ZONE, todayIn, wallTimeToIso } from "@calibra/shared/date-time";

/**
 * Pure helpers for the marketing schedule fields (a deal's window): an ISO instant split into the
 * shop's wall-clock day (`YYYY-MM-DD`, Gregorian — the picker shows it in Jalali under `fa`) and a
 * `HH:MM` time in the shop's zone (Tehran), and back. Never the browser's zone: an operator on a
 * UTC laptop who picks 14:30 must store the instant every surface shows as 14:30 Tehran.
 */

export interface ScheduleValue {
    /** Gregorian `YYYY-MM-DD` in the shop's zone, `""` when unset. */
    date: string;
    /** `HH:MM` in the shop's zone, `""` when unset (reads as the start of the day). */
    time: string;
}

/** Splits an ISO instant into the shop's wall date + time; `null` → empty field. */
export function isoToSchedule(iso: string | null | undefined, timeZone: string = SHOP_TIME_ZONE): ScheduleValue {
    const wall = isoToWallTime(iso, timeZone);
    return wall === null ? { date: "", time: "" } : { date: wall.ymd, time: wall.time };
}

/** Joins a shop wall date + time back into an ISO instant; `null` without a valid date. */
export function scheduleToIso(value: ScheduleValue, timeZone: string = SHOP_TIME_ZONE): string | null {
    const time = /^\d{2}:\d{2}$/.test(value.time) ? value.time : "00:00";
    return wallTimeToIso({ ymd: value.date, time }, timeZone);
}

/** True when both bounds are set and the end is not after the start (the API refuses it too). */
export function isInvertedWindow(start: ScheduleValue, end: ScheduleValue): boolean {
    const a = scheduleToIso(start);
    const b = scheduleToIso(end);
    return a !== null && b !== null && Date.parse(b) <= Date.parse(a);
}

/** The default window for new deals: from now until the shop's midnight `days` days on. */
export function defaultWindow(
    now: Date = new Date(),
    days = 1,
    timeZone: string = SHOP_TIME_ZONE,
): { start: ScheduleValue; end: ScheduleValue } {
    return {
        start: isoToSchedule(now.toISOString(), timeZone),
        end: { date: addDays(todayIn(timeZone, now), days), time: "00:00" },
    };
}

/** Whole-percent discount for the live price preview (display only; the API owns every price). */
export function previewDiscount(regular: number | null | undefined, price: number | null | undefined): number | null {
    if (!regular || !price || price >= regular) return null;
    return Math.floor(((regular - price) * 100) / regular);
}
