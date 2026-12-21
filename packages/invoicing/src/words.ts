/**
 * Persian number words, for the amount line of the printed invoice («پانصد و چهل و نه هزار و یکصد و
 * شصت و هفت تومان»). Formal invoice style: 100 is «یکصد» and a scale is always counted («یک هزار»,
 * «یک میلیون»), the way amounts are written on cheques. Parts are joined with « و ».
 */

const ONES = ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه"];
const TEENS = ["ده", "یازده", "دوازده", "سیزده", "چهارده", "پانزده", "شانزده", "هفده", "هجده", "نوزده"];
const TENS = ["", "", "بیست", "سی", "چهل", "پنجاه", "شصت", "هفتاد", "هشتاد", "نود"];
const HUNDREDS = ["", "یکصد", "دویست", "سیصد", "چهارصد", "پانصد", "ششصد", "هفتصد", "هشتصد", "نهصد"];

/** Scale words for each group of three digits, from the lowest; 10¹² is «تریلیون» as in Iranian banking. */
const SCALES = ["", "هزار", "میلیون", "میلیارد", "تریلیون"];

const JOIN = " و ";

/** The largest value {@link numberToPersianWords} spells: just under 10¹⁵. */
export const PERSIAN_WORDS_MAX = 999_999_999_999_999n;

/**
 * Spells a whole number in Persian words: `0` → «صفر», `549167` → «پانصد و چهل و نه هزار و یکصد و
 * شصت و هفت», a negative number gets «منفی». Accepts a safe integer or a `bigint` up to
 * {@link PERSIAN_WORDS_MAX} in magnitude; anything else throws a `RangeError`.
 */
export function numberToPersianWords(value: number | bigint): string {
    if (typeof value === "number" && !Number.isSafeInteger(value)) {
        throw new RangeError(`numberToPersianWords: ${value} is not a safe integer`);
    }
    let rest = BigInt(value);
    if (rest < 0n) return `منفی ${numberToPersianWords(-rest)}`;
    if (rest > PERSIAN_WORDS_MAX) throw new RangeError(`numberToPersianWords: ${value} is too large`);
    if (rest === 0n) return "صفر";

    const parts: string[] = [];
    for (let scale = 0; rest > 0n; scale += 1) {
        const group = Number(rest % 1000n);
        rest /= 1000n;
        if (group === 0) continue;
        const words = groupWords(group);
        parts.unshift(scale === 0 ? words : `${words} ${SCALES[scale]}`);
    }
    return parts.join(JOIN);
}

/** 1–999 in words. */
function groupWords(group: number): string {
    const parts: string[] = [];
    const hundreds = Math.floor(group / 100);
    const belowHundred = group % 100;
    if (hundreds > 0) parts.push(HUNDREDS[hundreds]!);
    if (belowHundred >= 10 && belowHundred < 20) {
        parts.push(TEENS[belowHundred - 10]!);
    } else {
        const tens = Math.floor(belowHundred / 10);
        const ones = belowHundred % 10;
        if (tens > 0) parts.push(TENS[tens]!);
        if (ones > 0) parts.push(ONES[ones]!);
    }
    return parts.join(JOIN);
}
