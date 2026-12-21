/**
 * The concrete reply-by time the start flow and the thread promise (`docs/support.md` §2 step 11):
 * «پاسخ اول تا یکشنبه ساعت ۱۱:۰۰», read on Tehran's clock whatever the browser's zone is, because
 * the team's hours are Tehran hours. Pure (the caller passes "now"), so the day words are tested.
 */

export const SUPPORT_TIMEZONE = "Asia/Tehran";

export type ReplyDay =
    | { kind: "today" }
    | { kind: "tomorrow" }
    | { kind: "weekday"; name: string }
    | { kind: "date"; label: string };

export interface ReplyMoment {
    day: ReplyDay;
    /** `۱۱:۰۰` / `11:00`, 24-hour. */
    time: string;
}

const dayKeyFormat = new Intl.DateTimeFormat("en-CA", {
    timeZone: SUPPORT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
});

/** Midnight-to-midnight days between two instants on Tehran's calendar. */
export function tehranDayDiff(target: Date, now: Date): number {
    const toDay = (date: Date) => Date.parse(`${dayKeyFormat.format(date)}T00:00:00Z`);
    return Math.round((toDay(target) - toDay(now)) / 86_400_000);
}

function intlLocale(locale: string): string {
    return locale === "fa" ? "fa-IR-u-ca-persian" : "en-US";
}

/** When `iso` falls, as a day word and a time on Tehran's clock. */
export function replyMoment(iso: string, now: Date, locale: string): ReplyMoment {
    const target = new Date(iso);
    const diff = tehranDayDiff(target, now);
    const time = new Intl.DateTimeFormat(intlLocale(locale), {
        timeZone: SUPPORT_TIMEZONE,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).format(target);
    let day: ReplyDay;
    if (diff <= 0) day = { kind: "today" };
    else if (diff === 1) day = { kind: "tomorrow" };
    else if (diff < 7) {
        day = {
            kind: "weekday",
            name: new Intl.DateTimeFormat(intlLocale(locale), { timeZone: SUPPORT_TIMEZONE, weekday: "long" }).format(target),
        };
    } else {
        day = {
            kind: "date",
            label: new Intl.DateTimeFormat(intlLocale(locale), {
                timeZone: SUPPORT_TIMEZONE,
                day: "numeric",
                month: "long",
            }).format(target),
        };
    }
    return { day, time };
}

/** A duration in the unit a person would say it in: under 90 minutes in minutes, under 2 days in hours. */
export function durationParts(minutes: number): { unit: "minutes" | "hours" | "days"; value: number } {
    if (minutes < 90) return { unit: "minutes", value: Math.max(1, Math.round(minutes)) };
    if (minutes < 48 * 60) return { unit: "hours", value: Math.round(minutes / 60) };
    return { unit: "days", value: Math.round(minutes / (24 * 60)) };
}
