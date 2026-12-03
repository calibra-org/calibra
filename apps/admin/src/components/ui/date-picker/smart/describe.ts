import { toPersianDigits } from "@raayti/shared/digits";

import { quarterLabel } from "../format";
import type { Calendar } from "../types";

import { daysBetween, opsFor, parseDayString } from "./calendar-ops";
import { monthName } from "./months";
import type { SmartValue } from "./parse-smart";

type Locale = "fa" | "en";

const WEEKDAYS: Record<Locale, readonly string[]> = {
    fa: ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"],
    en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

function digits(text: string, locale: Locale): string {
    return locale === "fa" ? toPersianDigits(text) : text;
}

interface DayParts {
    year: number;
    month: number;
    day: number;
}

function partsOf(value: string, calendar: Calendar): DayParts | null {
    const ops = opsFor(calendar);
    const date = parseDayString(ops, value);
    return date === null ? null : ops.parts(date);
}

/** «۲۰ بهمن ۱۴۰۵» / "February 9, 2027" / "20 Bahman 1405". Pass `withYear: false` to drop the year. */
export function formatDay(value: string, calendar: Calendar, locale: Locale, withYear = true): string {
    const parts = partsOf(value, calendar);
    if (parts === null) return value;
    const month = monthName({ calendar, month: parts.month }, locale);
    if (locale === "en" && calendar === "gregorian") {
        return withYear ? `${month} ${parts.day}, ${parts.year}` : `${month} ${parts.day}`;
    }
    return digits(withYear ? `${parts.day} ${month} ${parts.year}` : `${parts.day} ${month}`, locale);
}

/** A range with what both ends share said once: «۱۰ – ۲۰ بهمن ۱۴۰۵», «۱۳ آبان – ۲۰ بهمن ۱۴۰۵». */
export function formatRange(start: string, end: string, calendar: Calendar, locale: Locale): string {
    const a = partsOf(start, calendar);
    const b = partsOf(end, calendar);
    if (a === null || b === null) return `${start} – ${end}`;
    if (start === end) return formatDay(start, calendar, locale);
    if (a.year !== b.year) return `${formatDay(start, calendar, locale)} – ${formatDay(end, calendar, locale)}`;
    const gregorianEnglish = locale === "en" && calendar === "gregorian";
    if (a.month === b.month && !gregorianEnglish) return `${digits(String(a.day), locale)} – ${formatDay(end, calendar, locale)}`;
    return `${formatDay(start, calendar, locale, false)} – ${formatDay(end, calendar, locale)}`;
}

/**
 * The canonical text of a value — what the field shows once the operator leaves it or applies. It
 * always parses back to the same value, so reformatting never changes what was picked.
 */
export function formatSmartValue(value: SmartValue, calendar: Calendar, locale: Locale): string {
    const from = locale === "fa" ? "از" : "from";
    const until = locale === "fa" ? "تا" : "until";
    switch (value.kind) {
        case "day":
            return formatDay(value.day, calendar, locale);
        case "range":
            return formatRange(value.start, value.end, calendar, locale);
        case "from":
            return `${from} ${formatDay(value.start, calendar, locale)}`;
        case "until":
            return `${until} ${formatDay(value.end, calendar, locale)}`;
        case "period":
            return formatPeriod(value, calendar, locale);
    }
}

function formatPeriod(value: Extract<SmartValue, { kind: "period" }>, calendar: Calendar, locale: Locale): string {
    const parts = partsOf(value.start, calendar);
    if (parts === null) return value.value;
    const year = digits(String(parts.year), locale);
    if (value.granularity === "month") return `${monthName({ calendar, month: parts.month }, locale)} ${year}`;
    if (value.granularity === "quarter") {
        const quarter = Math.ceil(parts.month / 3);
        return `${quarterLabel(quarter, locale, calendar)} ${year}`;
    }
    if (value.granularity === "half_year") {
        const half = parts.month <= 6 ? 1 : 2;
        if (locale === "fa") return `نیمسال ${half === 1 ? "اول" : "دوم"} ${year}`;
        return `H${half} ${year}`;
    }
    return locale === "fa" ? `سال ${year}` : year;
}

/** How many days a value spans, or `null` for open ends. */
export function dayCount(value: SmartValue, calendar: Calendar): number | null {
    if (value.kind === "day") return 1;
    if (value.kind === "from" || value.kind === "until") return null;
    const ops = opsFor(calendar);
    const start = parseDayString(ops, value.start);
    const end = parseDayString(ops, value.end);
    if (start === null || end === null) return null;
    return daysBetween(start, end) + 1;
}

/** Weekday name of a stored day. */
export function weekdayOf(value: string, calendar: Calendar, locale: Locale): string | null {
    const date = parseDayString(opsFor(calendar), value);
    return date === null ? null : (WEEKDAYS[locale][date.getDay()] ?? null);
}

/**
 * The live "what I understood" line under the field: «۲۰ بهمن ۱۴۰۵ — دوشنبه» for a day,
 * «۱۳ آبان – ۲۰ بهمن ۱۴۰۵ · ۱۰۰ روز» for a range, «از ۱۰ بهمن ۱۴۰۵» for an open end.
 */
export function describeSmartValue(value: SmartValue, calendar: Calendar, locale: Locale): string {
    if (value.kind === "range" && value.start === value.end)
        return describeSmartValue({ kind: "day", day: value.start }, calendar, locale);
    const text = formatSmartValue(value, calendar, locale);
    if (value.kind === "day") {
        const weekday = weekdayOf(value.day, calendar, locale);
        return weekday === null ? text : `${text} — ${weekday}`;
    }
    const count = dayCount(value, calendar);
    if (count === null) return text;
    const days = locale === "fa" ? `${toPersianDigits(String(count))} روز` : `${count} ${count === 1 ? "day" : "days"}`;
    return `${text} · ${days}`;
}
