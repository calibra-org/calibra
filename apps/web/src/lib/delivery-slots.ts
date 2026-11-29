/**
 * Pure helpers for the delivery time-slot picker. The API owns availability and money; these only
 * shape what it returns for display (Jalali dates for Persian, per-day "from" price, reasons).
 */

export type SlotReason = "closed" | "no_delivery" | "cutoff" | "too_soon" | "full";

export interface SlotWindow {
    id: number;
    starts_at: string;
    ends_at: string;
    available: boolean;
    reason: SlotReason | null;
    remaining: number | null;
    surcharge: number;
    total_surcharge: number;
}

export interface SlotDay {
    date: string;
    weekday: number;
    available: boolean;
    reason: SlotReason | null;
    surcharge: number;
    windows: SlotWindow[];
}

/** A Tehran calendar day as a Date at noon there (safe from any timezone shift when formatted). */
function noonInTehran(date: string): Date {
    return new Date(`${date}T12:00:00+03:30`);
}

/** Western digits → Persian for fa. */
export function localizeDigits(value: string, locale: string): string {
    return locale === "fa" ? value.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!) : value;
}

/**
 * The three lines of a day card: weekday ("شنبه" / "Sat"), day of month and month ("۱۵ آذر" /
 * "Dec 6"), Jalali for Persian, Gregorian for English, always in Tehran's calendar day.
 */
export function dayCardLabel(date: string, locale: string): { weekday: string; dayMonth: string; full: string } {
    const day = noonInTehran(date);
    const tag = locale === "fa" ? "fa-IR-u-ca-persian" : "en-US";
    const zone = { timeZone: "Asia/Tehran" } as const;
    const weekday = new Intl.DateTimeFormat(tag, { weekday: locale === "fa" ? "long" : "short", ...zone }).format(day);
    const dayMonth = new Intl.DateTimeFormat(tag, { day: "numeric", month: locale === "fa" ? "long" : "short", ...zone }).format(
        day,
    );
    const full = new Intl.DateTimeFormat(tag, { weekday: "long", day: "numeric", month: "long", ...zone }).format(day);
    return { weekday, dayMonth, full };
}

/** `09:00`–`13:00` as "ساعت ۹ تا ۱۳" / "9:00–13:00" — whole hours lose the minutes in Persian. */
export function windowLabel(startsAt: string, endsAt: string, locale: string): string {
    const short = (clock: string) => {
        const [h = "0", m = "00"] = clock.split(":");
        const hour = String(Number(h));
        return m === "00" && locale === "fa" ? hour : `${hour}:${m}`;
    };
    if (locale === "fa") return `ساعت ${localizeDigits(short(startsAt), locale)} تا ${localizeDigits(short(endsAt), locale)}`;
    return `${short(startsAt)}–${short(endsAt)}`;
}

/**
 * What shipping costs on a day card: the rate's base price plus the day surcharge plus the cheapest
 * window surcharge still bookable that day (Digikala shows one price per day). `null` when nothing
 * is bookable. Display arithmetic only — the API prices the chosen slot into the totals.
 */
export function dayPrice(day: SlotDay, baseCost: number): number | null {
    const open = day.windows.filter((w) => w.available);
    if (open.length === 0) return null;
    return baseCost + Math.min(...open.map((w) => w.total_surcharge));
}

/** The `delivery.reasons.*` message key for an unavailable day / window. */
export function reasonKey(reason: SlotReason | null): string {
    switch (reason) {
        case "closed":
            return "closed";
        case "no_delivery":
            return "noDelivery";
        case "cutoff":
            return "cutoff";
        case "too_soon":
            return "tooSoon";
        case "full":
            return "full";
        default:
            return "unavailable";
    }
}

/** The first bookable (date, window), for preselecting the day the picker opens on. */
export function firstAvailableDay(days: SlotDay[]): SlotDay | null {
    return days.find((day) => day.available) ?? null;
}
