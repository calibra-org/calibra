/**
 * Jalali (Solar Hijri) ⇄ Gregorian conversion for the birthday picker. Dates are always stored and
 * sent to the API as Gregorian `YYYY-MM-DD`; Persian shoppers pick and read them in the Jalali
 * calendar. Algorithm: the 33-year-cycle arithmetic of jalaali-js (Behrooz Seyed-Abbassi / Roozbeh
 * Pournader), valid for Jalali years 1–3177.
 */

export interface CalendarDate {
    year: number;
    month: number;
    day: number;
}

const BREAKS = [
    -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178,
] as const;

function div(a: number, b: number): number {
    return Math.trunc(a / b);
}

function mod(a: number, b: number): number {
    return a - Math.trunc(a / b) * b;
}

/** Leap information for a Jalali year: `leap` (0 = leap), the Gregorian year and the day of March of 1 Farvardin. */
function jalCal(jy: number): { leap: number; gy: number; march: number } {
    const gy = jy + 621;
    let leapJ = -14;
    let jp: number = BREAKS[0];
    let jump = 0;
    for (let i = 1; i < BREAKS.length; i += 1) {
        const jm = BREAKS[i]!;
        jump = jm - jp;
        if (jy < jm) break;
        leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
        jp = jm;
    }
    let n = jy - jp;
    leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
    if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
    const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
    const march = 20 + leapJ - leapG;
    if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    let leap = mod(mod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
    return { leap, gy, march };
}

function g2d(gy: number, gm: number, gd: number): number {
    const d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
    return d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
}

function d2g(jdn: number): CalendarDate {
    let j = 4 * jdn + 139361631;
    j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
    const i = div(mod(j, 1461), 4) * 5 + 308;
    const day = div(mod(i, 153), 5) + 1;
    const month = mod(div(i, 153), 12) + 1;
    const year = div(j, 1461) - 100100 + div(8 - month, 6);
    return { year, month, day };
}

function j2d(jy: number, jm: number, jd: number): number {
    const r = jalCal(jy);
    return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn: number): CalendarDate {
    const gy = d2g(jdn).year;
    let jy = gy - 621;
    const r = jalCal(jy);
    const jdn1f = g2d(gy, 3, r.march);
    let k = jdn - jdn1f;
    if (k >= 0) {
        if (k <= 185) return { year: jy, month: 1 + div(k, 31), day: mod(k, 31) + 1 };
        k -= 186;
    } else {
        jy -= 1;
        k += 179;
        if (r.leap === 1) k += 1;
    }
    return { year: jy, month: 7 + div(k, 30), day: mod(k, 30) + 1 };
}

export function toJalali(date: CalendarDate): CalendarDate {
    return d2j(g2d(date.year, date.month, date.day));
}

export function toGregorian(date: CalendarDate): CalendarDate {
    return d2g(j2d(date.year, date.month, date.day));
}

export function isJalaliLeapYear(year: number): boolean {
    return jalCal(year).leap === 0;
}

/** Days in a Jalali month: 31 for the first six, 30 for the next five, 29/30 for Esfand. */
export function jalaliMonthLength(year: number, month: number): number {
    if (month <= 6) return 31;
    if (month <= 11) return 30;
    return isJalaliLeapYear(year) ? 30 : 29;
}

export function gregorianMonthLength(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Parse `YYYY-MM-DD` (Gregorian) into its parts, or null. */
export function parseIsoDate(value: string | null | undefined): CalendarDate | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
    if (!match) return null;
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (month < 1 || month > 12 || day < 1 || day > gregorianMonthLength(year, month)) return null;
    return { year, month, day };
}

export function toIsoDate(date: CalendarDate): string {
    return `${String(date.year).padStart(4, "0")}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

export const JALALI_MONTHS_FA = [
    "فروردین",
    "اردیبهشت",
    "خرداد",
    "تیر",
    "مرداد",
    "شهریور",
    "مهر",
    "آبان",
    "آذر",
    "دی",
    "بهمن",
    "اسفند",
] as const;

/** A stored Gregorian date as the shopper reads it: `۳۱ اردیبهشت ۱۳۷۵` in fa, `May 20, 1996` in en. */
export function formatBirthDate(iso: string | null | undefined, locale: string): string {
    const date = parseIsoDate(iso);
    if (!date) return "";
    if (locale === "fa") {
        const j = toJalali(date);
        const digits = new Intl.NumberFormat("fa-IR", { useGrouping: false });
        return `${digits.format(j.day)} ${JALALI_MONTHS_FA[j.month - 1]} ${digits.format(j.year)}`;
    }
    return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(
        new Date(Date.UTC(date.year, date.month - 1, date.day)),
    );
}
