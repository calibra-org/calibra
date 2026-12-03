import type { Calendar } from "../types";

/** A month in a named calendar, 1-based. */
export interface MonthRef {
    calendar: Calendar;
    month: number;
}

/** Display names, index 0 = month 1. */
export const MONTH_NAMES: Record<Calendar, Record<"fa" | "en", readonly string[]>> = {
    jalali: {
        fa: ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"],
        en: [
            "Farvardin",
            "Ordibehesht",
            "Khordad",
            "Tir",
            "Mordad",
            "Shahrivar",
            "Mehr",
            "Aban",
            "Azar",
            "Dey",
            "Bahman",
            "Esfand",
        ],
    },
    gregorian: {
        fa: ["ژانویه", "فوریه", "مارس", "آوریل", "مه", "ژوئن", "ژوئیه", "اوت", "سپتامبر", "اکتبر", "نوامبر", "دسامبر"],
        en: [
            "January",
            "February",
            "March",
            "April",
            "May",
            "June",
            "July",
            "August",
            "September",
            "October",
            "November",
            "December",
        ],
    },
};

/** Extra spellings people type, already in the normalized form (no madda, Persian ی / ک, lowercase). */
const JALALI_ALIASES: readonly (readonly string[])[] = [
    ["فروردین", "فرودین", "farvardin"],
    ["اردیبهشت", "اردبهشت", "ordibehesht"],
    ["خرداد", "khordad"],
    ["تیر", "tir"],
    ["مرداد", "امرداد", "mordad", "amordad"],
    ["شهریور", "shahrivar"],
    ["مهر", "mehr"],
    ["ابان", "aban"],
    ["اذر", "azar"],
    ["دی", "dey", "dei"],
    ["بهمن", "bahman"],
    ["اسفند", "esfand"],
];

const GREGORIAN_ALIASES: readonly (readonly string[])[] = [
    ["january", "jan", "ژانویه", "ژانویه", "ژانوی", "جنوری"],
    ["february", "feb", "فوریه", "فبریه", "فوریه"],
    ["march", "mar", "مارس", "مارچ"],
    ["april", "apr", "اوریل", "اپریل"],
    ["may", "مه", "می"],
    ["june", "jun", "ژوئن", "جون", "ژوین"],
    ["july", "jul", "ژوئیه", "ژوییه", "جولای"],
    ["august", "aug", "اوت", "اگوست", "اگست"],
    ["september", "sep", "sept", "سپتامبر"],
    ["october", "oct", "اکتبر"],
    ["november", "nov", "نوامبر"],
    ["december", "dec", "دسامبر"],
];

interface Entry {
    key: string;
    ref: MonthRef;
}

const ENTRIES: Entry[] = [];
const EXACT = new Map<string, MonthRef>();
for (const [calendar, table] of [
    ["jalali", JALALI_ALIASES],
    ["gregorian", GREGORIAN_ALIASES],
] as const) {
    table.forEach((aliases, index) => {
        for (const key of aliases) {
            const ref = { calendar, month: index + 1 };
            ENTRIES.push({ key, ref });
            if (!EXACT.has(key)) EXACT.set(key, ref);
        }
    });
}

/** Persian or Latin letters only — the fuzzy matcher never guesses for a number or a symbol. */
const WORD = /^[\p{L}]+$/u;

/**
 * Resolve a token to a month. Exact spellings win; otherwise a unique prefix of three letters or
 * more («فرور», «اسف», «sept»), then a unique spelling one edit away for words of four letters or
 * more («بهمم», «اسفنند», «febuary» is two away and stays unknown).
 */
export function lookupMonth(token: string): MonthRef | null {
    const exact = EXACT.get(token);
    if (exact !== undefined) return exact;
    if (!WORD.test(token) || token.length < 3) return null;

    const byPrefix = uniqueRef(ENTRIES.filter((entry) => entry.key.length > token.length && entry.key.startsWith(token)));
    if (byPrefix !== null) return byPrefix;

    if (token.length < 4) return null;
    return uniqueRef(ENTRIES.filter((entry) => entry.key.length >= 4 && withinOneEdit(token, entry.key)));
}

/** Months whose spellings start with `prefix` — the completions offered while a name is half typed. */
export function monthsStartingWith(prefix: string): MonthRef[] {
    if (!WORD.test(prefix)) return [];
    const seen = new Set<string>();
    const out: MonthRef[] = [];
    for (const entry of ENTRIES) {
        if (!entry.key.startsWith(prefix) || entry.key === prefix) continue;
        const id = `${entry.ref.calendar}:${entry.ref.month}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(entry.ref);
    }
    return out;
}

function uniqueRef(entries: Entry[]): MonthRef | null {
    const first = entries[0];
    if (first === undefined) return null;
    const same = entries.every((entry) => entry.ref.calendar === first.ref.calendar && entry.ref.month === first.ref.month);
    return same ? first.ref : null;
}

/** Levenshtein distance ≤ 1 without building the matrix. */
function withinOneEdit(a: string, b: string): boolean {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    let j = 0;
    let edits = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
            i += 1;
            j += 1;
            continue;
        }
        edits += 1;
        if (edits > 1) return false;
        if (a.length > b.length) i += 1;
        else if (a.length < b.length) j += 1;
        else {
            i += 1;
            j += 1;
        }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Display name of a month in the UI locale. */
export function monthName(ref: MonthRef, locale: "fa" | "en"): string {
    return MONTH_NAMES[ref.calendar][locale][ref.month - 1] ?? String(ref.month);
}
