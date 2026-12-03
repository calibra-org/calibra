/** The store's business day runs on Tehran time, whatever timezone the operator's browser is in. */
export const STORE_TIME_ZONE = "Asia/Tehran";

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
