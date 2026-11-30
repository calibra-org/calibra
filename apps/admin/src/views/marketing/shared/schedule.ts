/**
 * Pure helpers for the marketing schedule fields (a deal's window): an ISO instant split into the
 * operator's local calendar day (`YYYY-MM-DD`, Gregorian — the picker shows it in Jalali under `fa`)
 * and a `HH:MM` time, and back.
 */

export interface ScheduleValue {
    /** Gregorian `YYYY-MM-DD` in the operator's local time, `""` when unset. */
    date: string;
    /** `HH:MM`, `""` when unset (reads as the start of the day). */
    time: string;
}

function pad(value: number): string {
    return String(value).padStart(2, "0");
}

/** Splits an ISO instant into the operator's local date + time; `null` → empty field. */
export function isoToSchedule(iso: string | null | undefined): ScheduleValue {
    if (!iso) return { date: "", time: "" };
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return { date: "", time: "" };
    return {
        date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
        time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
    };
}

/** Joins a local date + time back into an ISO instant; `null` without a valid date. */
export function scheduleToIso(value: ScheduleValue): string | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value.date)) return null;
    const time = /^\d{2}:\d{2}$/.test(value.time) ? value.time : "00:00";
    const date = new Date(`${value.date}T${time}:00`);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** True when both bounds are set and the end is not after the start (the API refuses it too). */
export function isInvertedWindow(start: ScheduleValue, end: ScheduleValue): boolean {
    const a = scheduleToIso(start);
    const b = scheduleToIso(end);
    return a !== null && b !== null && Date.parse(b) <= Date.parse(a);
}

/** The default window for new deals: from now until the end of today + `days` (local midnight). */
export function defaultWindow(now: Date = new Date(), days = 1): { start: ScheduleValue; end: ScheduleValue } {
    const end = new Date(now);
    end.setDate(end.getDate() + days);
    end.setHours(0, 0, 0, 0);
    return { start: isoToSchedule(now.toISOString()), end: isoToSchedule(end.toISOString()) };
}

/** Whole-percent discount for the live price preview (display only; the API owns every price). */
export function previewDiscount(regular: number | null | undefined, price: number | null | undefined): number | null {
    if (!regular || !price || price >= regular) return null;
    return Math.floor(((regular - price) * 100) / regular);
}
