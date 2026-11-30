/**
 * Formatting for the delivery estimates the API computes (`dispatch_date`, `estimated_delivery`):
 * Tehran calendar days as `YYYY-MM-DD`. The API owns the rules (handling time, cutoff, working days,
 * holidays, transit); these helpers only print the dates — Jalali for Persian, Gregorian for
 * English — so the storefront and the admin preview read the same.
 */

const TEHRAN = "Asia/Tehran";

/** A Tehran calendar day as an instant at noon there, safe from any timezone shift when formatted. */
function noonInTehran(date: string): Date {
    return new Date(`${date}T12:00:00+03:30`);
}

function tagFor(locale: string): string {
    return locale === "fa" ? "fa-IR-u-ca-persian" : "en-US";
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    const key = `${locale}|${JSON.stringify(options)}`;
    let cached = formatterCache.get(key);
    if (!cached) {
        cached = new Intl.DateTimeFormat(tagFor(locale), { ...options, timeZone: TEHRAN });
        formatterCache.set(key, cached);
    }
    return cached;
}

const DAY_MONTH: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" };
const DAY_MONTH_SHORT: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };

/** One delivery day: «۱۲ آذر» / "Dec 3". */
export function formatDeliveryDay(date: string, locale: string): string {
    return formatter(locale, locale === "fa" ? DAY_MONTH : DAY_MONTH_SHORT).format(noonInTehran(date));
}

/** One delivery day with its weekday: «پنجشنبه ۱۲ آذر» / "Thu, Dec 3". */
export function formatDeliveryWeekday(date: string, locale: string): string {
    const options: Intl.DateTimeFormatOptions =
        locale === "fa" ? { weekday: "long", ...DAY_MONTH } : { weekday: "short", ...DAY_MONTH_SHORT };
    return formatter(locale, options).format(noonInTehran(date));
}

/**
 * A delivery range: «۱۳ تا ۱۶ آذر» within one Jalali month, «۲۹ آبان تا ۲ آذر» across months, a
 * single day when `from === to`; "Dec 4 – 7" / "Nov 29 – Dec 2" in English.
 */
export function formatDeliveryRange(from: string, to: string, locale: string): string {
    if (from === to) return formatDeliveryDay(from, locale);
    if (locale !== "fa") {
        return formatter(locale, DAY_MONTH_SHORT).formatRange(noonInTehran(from), noonInTehran(to));
    }
    const parts = (date: string) => {
        const pieces = formatter(locale, DAY_MONTH).formatToParts(noonInTehran(date));
        return {
            day: pieces.find((p) => p.type === "day")?.value ?? "",
            month: pieces.find((p) => p.type === "month")?.value ?? "",
        };
    };
    const start = parts(from);
    const end = parts(to);
    if (start.month === end.month) return `${start.day} تا ${end.day} ${end.month}`;
    return `${start.day} ${start.month} تا ${end.day} ${end.month}`;
}

/** Whole days between two `YYYY-MM-DD` dates (`to - from`). */
export function daysBetween(from: string, to: string): number {
    return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
