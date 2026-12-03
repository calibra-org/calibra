import { getDateLib, getDayInMonth } from "../date-lib";
import type { Calendar } from "../types";

/**
 * The few calendar operations the smart parser needs, on local-midnight `Date`s. Months are
 * 1-based. Building a date never rolls over: an impossible day returns `null`, so «۳۰ اسفند ۱۴۰۴»
 * is reported instead of silently becoming «۱ فروردین ۱۴۰۵».
 */
export interface CalendarOps {
    calendar: Calendar;
    make(year: number, month: number, day: number): Date | null;
    parts(date: Date): { year: number; month: number; day: number };
    daysInMonth(year: number, month: number): number;
    weekStartsOn: 0 | 6;
}

const gregorian: CalendarOps = {
    calendar: "gregorian",
    make(year, month, day) {
        if (!validYear(year) || month < 1 || month > 12 || day < 1 || day > this.daysInMonth(year, month)) return null;
        const date = new Date(year, month - 1, day);
        date.setFullYear(year);
        return date;
    },
    parts(date) {
        return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
    },
    daysInMonth(year, month) {
        const date = new Date(year, month, 0);
        date.setFullYear(year, month, 0);
        return date.getDate();
    },
    weekStartsOn: 0,
};

const jalaliLib = getDateLib("jalali");

const jalali: CalendarOps = {
    calendar: "jalali",
    make(year, month, day) {
        if (!validYear(year) || month < 1 || month > 12 || day < 1 || day > this.daysInMonth(year, month)) return null;
        return jalaliLib.newDate(year, month - 1, day);
    },
    parts(date) {
        return { year: jalaliLib.getYear(date), month: jalaliLib.getMonth(date) + 1, day: getDayInMonth(date, jalaliLib) };
    },
    daysInMonth(year, month) {
        if (month <= 6) return 31;
        if (month <= 11) return 30;
        /** Esfand has 30 days in a leap year: the 30th then still lands in month 12. */
        return jalaliLib.getMonth(jalaliLib.newDate(year, 11, 30)) === 11 ? 30 : 29;
    },
    weekStartsOn: 6,
};

function validYear(year: number): boolean {
    return Number.isInteger(year) && year >= 100 && year <= 9999;
}

export function opsFor(calendar: Calendar): CalendarOps {
    return calendar === "jalali" ? jalali : gregorian;
}

/** Calendar-agnostic day arithmetic on local-midnight dates. */
export function addDays(date: Date, days: number): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Midnight of the same local day. */
export function startOfDay(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Whole days from `a` to `b` (DST-safe: compares calendar days, not milliseconds). */
export function daysBetween(a: Date, b: Date): number {
    return Math.round(
        (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) /
            86_400_000,
    );
}

/** Move by whole months in a calendar, clamping the day (31 Shahrivar + 1 month → 30 Mehr). */
export function addMonths(ops: CalendarOps, date: Date, months: number): Date {
    const { year, month, day } = ops.parts(date);
    const index = year * 12 + (month - 1) + months;
    const nextYear = Math.floor(index / 12);
    const nextMonth = (index % 12) + 1;
    return ops.make(nextYear, nextMonth, Math.min(day, ops.daysInMonth(nextYear, nextMonth))) ?? date;
}

export function startOfMonth(ops: CalendarOps, date: Date): Date {
    const { year, month } = ops.parts(date);
    return ops.make(year, month, 1) ?? date;
}

export function startOfWeek(ops: CalendarOps, date: Date): Date {
    return addDays(date, -((date.getDay() - ops.weekStartsOn + 7) % 7));
}

/** ASCII `YYYY-MM-DD` of `date` in the calendar — the picker's storage format. */
export function dayString(ops: CalendarOps, date: Date): string {
    const { year, month, day } = ops.parts(date);
    return `${year}-${pad(month)}-${pad(day)}`;
}

/** Inverse of {@link dayString}; `null` for anything that is not a real day. */
export function parseDayString(ops: CalendarOps, value: string): Date | null {
    const match = /^(\d{3,4})-(\d{1,2})-(\d{1,2})$/.exec(value);
    if (match === null) return null;
    return ops.make(Number(match[1]), Number(match[2]), Number(match[3]));
}

export function pad(n: number): string {
    return String(n).padStart(2, "0");
}
