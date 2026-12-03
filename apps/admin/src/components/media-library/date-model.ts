import { calendarForLocale, dateToValueString, getDateLib } from "#/components/ui/date-picker/date-lib";
import type { DateFilterValue } from "#/components/ui/date-picker/types";

/**
 * The media date menu's rules (presets, recent months and years in the locale's calendar), unit-tested
 * in `library-model.test.ts`. Imported only by the lazily loaded menu (`media-date-menu.tsx`), so the
 * Jalali calendar is not part of the library's first load.
 */

/** Quick date picks in the date menu. */
export const DATE_PRESETS = ["today", "last7", "last30", "thisMonth", "lastMonth"] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

const DAY_MS = 86_400_000;

/** A preset as a date-picker value in the locale's calendar (Jalali for fa). */
export function presetValue(preset: DatePreset, locale: "fa" | "en", now: Date = new Date()): DateFilterValue {
    const calendar = calendarForLocale(locale);
    const lib = getDateLib(calendar);
    const day = (date: Date) => dateToValueString(date, "day", lib);
    switch (preset) {
        case "today":
            return { calendar, operator: "within", granularity: "day", start: day(now), end: day(now) };
        case "last7":
            return {
                calendar,
                operator: "within",
                granularity: "day",
                start: day(new Date(now.getTime() - 6 * DAY_MS)),
                end: day(now),
            };
        case "last30":
            return {
                calendar,
                operator: "within",
                granularity: "day",
                start: day(new Date(now.getTime() - 29 * DAY_MS)),
                end: day(now),
            };
        case "thisMonth":
            return { calendar, operator: "in", granularity: "month", value: dateToValueString(now, "month", lib) };
        case "lastMonth":
            return {
                calendar,
                operator: "in",
                granularity: "month",
                value: dateToValueString(lib.addMonths(lib.startOfMonth(now), -1), "month", lib),
            };
    }
}

/** The recent months before last month (newest first), for the date menu's quick month list. */
export function recentMonths(locale: "fa" | "en", count: number, now: Date = new Date()): DateFilterValue[] {
    const calendar = calendarForLocale(locale);
    const lib = getDateLib(calendar);
    const start = lib.startOfMonth(now);
    return Array.from({ length: count }, (_, index) => ({
        calendar,
        operator: "in" as const,
        granularity: "month" as const,
        value: dateToValueString(lib.addMonths(start, -(index + 2)), "month", lib),
    }));
}

/** This year and the previous ones, newest first. */
export function recentYears(locale: "fa" | "en", count: number, now: Date = new Date()): DateFilterValue[] {
    const calendar = calendarForLocale(locale);
    const lib = getDateLib(calendar);
    const year = lib.getYear(now);
    return Array.from({ length: count }, (_, index) => ({
        calendar,
        operator: "in" as const,
        granularity: "year" as const,
        value: String(year - index),
    }));
}

/** Which preset a value is, so the trigger can say «۷ روز اخیر» instead of the raw range. */
export function presetOf(value: DateFilterValue, locale: "fa" | "en", now: Date = new Date()): DatePreset | null {
    const key = JSON.stringify(value);
    return DATE_PRESETS.find((preset) => JSON.stringify(presetValue(preset, locale, now)) === key) ?? null;
}
