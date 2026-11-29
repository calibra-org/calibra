/**
 * Jalali (Solar Hijri) → Gregorian conversion for the dates Digikala prints on reviews and questions
 * (`"2 آذر 1405"`). Arithmetic algorithm (the widely used `jdf` routine), valid for the whole
 * modern range; no dependency.
 */

const MONTHS: Record<string, number> = {
    فروردین: 1,
    اردیبهشت: 2,
    خرداد: 3,
    تیر: 4,
    مرداد: 5,
    امرداد: 5,
    شهریور: 6,
    مهر: 7,
    آبان: 8,
    آذر: 9,
    دی: 10,
    بهمن: 11,
    اسفند: 12,
};

/** Persian / Arabic-Indic digits → ASCII. */
export function asciiDigits(input: string): string {
    return input
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function jalaliToGregorian(jy: number, jm: number, jd: number): { year: number; month: number; day: number } {
    const y = jy + 1595;
    let days =
        -355668 +
        365 * y +
        Math.floor(y / 33) * 8 +
        Math.floor(((y % 33) + 3) / 4) +
        jd +
        (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
    let gy = 400 * Math.floor(days / 146097);
    days %= 146097;
    if (days > 36524) {
        days -= 1;
        gy += 100 * Math.floor(days / 36524);
        days %= 36524;
        if (days >= 365) days += 1;
    }
    gy += 4 * Math.floor(days / 1461);
    days %= 1461;
    if (days > 365) {
        gy += Math.floor((days - 1) / 365);
        days = (days - 1) % 365;
    }
    let gd = days + 1;
    const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
    const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let gm = 0;
    while (gm < 12 && gd > monthDays[gm]!) {
        gd -= monthDays[gm]!;
        gm += 1;
    }
    return { year: gy, month: gm + 1, day: gd };
}

/** `"2 آذر 1405"` (any digit script) → a UTC noon `Date`; `null` when it is not that shape. */
export function parseJalaliDate(text: unknown): Date | null {
    if (typeof text !== "string") return null;
    const match = /^(\d{1,2})\s+(\S+)\s+(\d{4})$/.exec(asciiDigits(text.trim()));
    if (!match) return null;
    const month = MONTHS[match[2]!];
    if (!month) return null;
    const g = jalaliToGregorian(Number(match[3]), month, Number(match[1]));
    return new Date(Date.UTC(g.year, g.month - 1, g.day, 12, 0, 0));
}
