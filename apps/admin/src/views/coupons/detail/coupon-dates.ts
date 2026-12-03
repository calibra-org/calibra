/**
 * Coupon dates are shop days in Iran (`docs/detail-pages.md` §4.A, coupon P0). The form holds a
 * Gregorian `YYYY-MM-DD` for the day in Asia/Tehran; the API stores instants:
 *
 * - a start is the first instant of its Tehran day (`00:00 +03:30`, i.e. 20:30 UTC the day before);
 * - an expiry is the last instant of its Tehran day (`23:59:59.999 +03:30`), so «تا ۹ آذر» is valid
 *   all through 9 Azar.
 *
 * The shown day is derived in the Tehran zone (never by slicing the UTC string, which put any expiry
 * after 20:30 UTC on the next day), and an unchanged day is never sent, so a saved instant such as
 * `…T14:47:48Z` round-trips untouched.
 */

/** Iran has kept standard time all year since 2022, so the offset is fixed. */
const TEHRAN_OFFSET = "+03:30";

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` (the Tehran day) → the ISO instant that starts or ends it; `""` → `null`. */
export function couponDateToIso(day: string, edge: "start" | "end"): string | null {
    if (day === "") return null;
    if (!DAY.test(day)) return null;
    const time = edge === "start" ? "00:00:00.000" : "23:59:59.999";
    const date = new Date(`${day}T${time}${TEHRAN_OFFSET}`);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const TEHRAN_DAY = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
});

/** An ISO instant → its calendar day in Asia/Tehran (`YYYY-MM-DD`); `null` / invalid → `""`. */
export function isoToCouponDate(iso: string | null | undefined): string {
    if (iso === null || iso === undefined || iso === "") return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return TEHRAN_DAY.format(date);
}

/**
 * The PATCH value for a date field: `undefined` (leave it out) when the day did not change, else the
 * instant for the new day (or `null` to clear it).
 */
export function couponDatePatch(savedIso: string | null, day: string, edge: "start" | "end"): string | null | undefined {
    if (isoToCouponDate(savedIso) === day) return undefined;
    return couponDateToIso(day, edge);
}

/** Today in Asia/Tehran (`YYYY-MM-DD`). */
export function tehranToday(now: Date = new Date()): string {
    return TEHRAN_DAY.format(now);
}
