import { toPersianDigits } from "@raayti/shared/digits";

import { dayCount, describeSmartValue, formatDay, weekdayOf } from "./smart/describe";
import { monthName } from "./smart/months";
import type { SmartDateResult, SmartValue } from "./smart/parse-smart";
import type { Calendar } from "./types";

type Translate = (key: string, values?: Record<string, string | number>) => string;

export interface SmartStatus {
    text: string;
    /** `muted`: understood or a gentle nudge while typing; `danger`: a real, explained problem. */
    tone: "muted" | "faint" | "danger";
}

/**
 * The live line under the date field. Understood text reads back as a sentence («۲۰ بهمن ۱۴۰۵ —
 * سه‌شنبه»); text that is still being typed gets a gentle nudge instead of a red «نامعتبر است»;
 * only a date that cannot exist (or is out of bounds) is painted as an error, with the reason.
 * Returns `null` when nothing is typed, so the caller can show its standing hint.
 */
export function smartStatus(
    parsed: SmartDateResult | null,
    calendar: Calendar,
    locale: "fa" | "en",
    t: Translate,
): SmartStatus | null {
    if (parsed === null) return null;
    const n = (value: number) => (locale === "fa" ? toPersianDigits(String(value)) : String(value));
    if (parsed.ok) {
        const text = describeSmartValue(parsed.value, calendar, locale);
        return { text: parsed.swapped ? `${text} · ${t("swapped")}` : text, tone: "muted" };
    }
    const error = parsed.error;
    switch (error.code) {
        case "empty":
            return null;
        case "unknown":
            return { text: t(parsed.alternatives.length > 0 ? "error.didYouMean" : "error.unknown"), tone: "muted" };
        case "dayOutOfMonth":
            return {
                text: t("error.dayOutOfMonth", { day: n(error.day), month: monthName(error.month, locale), year: n(error.year) }),
                tone: "danger",
            };
        case "dayNeverInMonth":
            return {
                text: t("error.dayNeverInMonth", { day: n(error.day), month: monthName(error.month, locale) }),
                tone: "danger",
            };
        case "badMonth":
            return { text: t("error.badMonth", { month: n(error.month) }), tone: "danger" };
        case "badDay":
            return { text: t("error.badDay", { day: n(error.day) }), tone: "danger" };
        case "beforeMin":
            return { text: t("error.beforeMin", { date: formatDay(error.bound, calendar, locale) }), tone: "danger" };
        case "afterMax":
            return { text: t("error.afterMax", { date: formatDay(error.bound, calendar, locale) }), tone: "danger" };
        case "needSingle":
            return { text: t("error.needSingle"), tone: "danger" };
    }
}

/** The quiet detail beside a suggestion: its weekday, or how many days it spans. */
export function suggestionDetail(value: SmartValue, calendar: Calendar, locale: "fa" | "en"): string | null {
    if (value.kind === "day") return weekdayOf(value.day, calendar, locale);
    if (value.kind === "range" && value.start === value.end) return weekdayOf(value.start, calendar, locale);
    const count = dayCount(value, calendar);
    if (count === null) return null;
    return locale === "fa" ? `${toPersianDigits(String(count))} روز` : `${count} ${count === 1 ? "day" : "days"}`;
}
