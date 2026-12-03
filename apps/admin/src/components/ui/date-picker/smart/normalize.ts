import { toEnglishDigits } from "@raayti/shared/digits";

/**
 * Folds free text into the one spelling the smart parser's grammar is written against:
 *
 * - Persian (۰–۹) and Arabic-Indic (٠–٩) digits → ASCII;
 * - Arabic ي / ى / ك / ة / ۀ → Persian ی / ک / ه, hamza and diacritics dropped, آ → ا (so «آبان»,
 *   «ابان», «آذر», «آخر» all match one key);
 * - ZWNJ, joiners and bidi marks → a space, so «سه‌شنبه» and «سه شنبه» are the same two tokens;
 * - every dash that is not the ASCII hyphen → « – », commas → space, lowercase, single spaces;
 * - a number glued to a word is split from it: «۲۰بهمن» → `20 بهمن`, `2025q4` → `2025 q4`;
 * - an ordinal suffix on a number is dropped: «۲۰ام», «20 ام», «20م», «20th» → `20`;
 * - the izafe «ی» left after a ZWNJ («هفته‌ی پیش») is dropped.
 *
 * Phrase folding (number words, weekdays, multi-word month names) happens afterwards in
 * {@link foldPhrases} so this pass stays a cheap character map.
 */
export function normalizeText(raw: string): string {
    let s = toEnglishDigits(raw).toLowerCase();
    s = s
        .replace(/[يى]/g, "ی")
        .replace(/ك/g, "ک")
        .replace(/[ةۀ]/g, "ه")
        .replace(/[أإٱ]/g, "ا")
        .replace(/آ/g, "ا")
        .replace(/ؤ/g, "و")
        .replace(/[ً-ٰٟـ]/g, "")
        .replace(/[​-‏‪-‮⁦-⁩ ]/g, " ")
        .replace(/[،,؛;]/g, " ")
        .replace(/٫/g, ".")
        .replace(/\s*[–—−‒―]\s*/g, " – ")
        .replace(/(\d)(\p{L})/gu, "$1 $2")
        .replace(/\s+/g, " ")
        .trim();
    s = s.replace(/(\d+)\s?(?:ام|م|th|st|nd|rd)(?= |$)/g, "$1");
    s = s.replace(/ ی(?= |$)/g, "");
    return s;
}

const UNITS = ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه"] as const;
const TEENS: Record<number, readonly string[]> = {
    10: ["ده"],
    11: ["یازده"],
    12: ["دوازده"],
    13: ["سیزده"],
    14: ["چهارده"],
    15: ["پانزده", "پونزده"],
    16: ["شانزده", "شونزده"],
    17: ["هفده", "هیفده"],
    18: ["هجده", "هیجده"],
    19: ["نوزده"],
};

/** Every spelling of the cardinal `n` (1–31). */
function cardinals(n: number): string[] {
    if (n < 10) return [UNITS[n]];
    if (n < 20) return [...TEENS[n]];
    const tens = n < 30 ? "بیست" : "سی";
    const unit = n % 10;
    return unit === 0 ? [tens] : [`${tens} و ${UNITS[unit]}`];
}

/** Every spelling of the ordinal `n` (1–31): «یکم», «سوم», «بیستم», «سی ام», «بیست و یکم», … */
function ordinals(n: number): string[] {
    return cardinals(n).flatMap((word) => {
        if (word.endsWith("سه")) return [`${word.slice(0, -2)}سوم`];
        if (word.endsWith("سی")) return [`${word}ام`, `${word} ام`];
        return [`${word}م`];
    });
}

/** JS `getDay()` index per weekday spelling (already normalized). */
const WEEKDAY_WORDS: Record<string, number> = {
    یکشنبه: 0,
    "یک شنبه": 0,
    دوشنبه: 1,
    "دو شنبه": 1,
    سهشنبه: 2,
    "سه شنبه": 2,
    چهارشنبه: 3,
    "چهار شنبه": 3,
    چارشنبه: 3,
    پنجشنبه: 4,
    "پنج شنبه": 4,
    جمعه: 5,
    شنبه: 6,
    sunday: 0,
    sun: 0,
    monday: 1,
    mon: 1,
    tuesday: 2,
    tue: 2,
    tues: 2,
    wednesday: 3,
    wed: 3,
    thursday: 4,
    thu: 4,
    thur: 4,
    thurs: 4,
    friday: 5,
    fri: 5,
    saturday: 6,
    sat: 6,
};

/** Multi-word spellings that collapse to one token before the grammar runs. */
const JOINED_WORDS: Record<string, string> = {
    "اردی بهشت": "اردیبهشت",
    "پس فردا": "پسفردا",
    "پس پریروز": "پسپریروز",
    "نیم سال": "نیمسال",
    "سه ماهه": "فصل",
    "day before yesterday": "پریروز",
    "the day before yesterday": "پریروز",
    "day after tomorrow": "پسفردا",
    "the day after tomorrow": "پسفردا",
    "سی و یک": "31",
};

/** Phrase → replacement token. Built once; keys are normalized. */
const PHRASES = new Map<string, string>();
for (let n = 1; n <= 31; n += 1) {
    for (const word of [...cardinals(n), ...ordinals(n)]) PHRASES.set(word, String(n));
}
PHRASES.set("یه", "1");
PHRASES.set("یکم", "1");
for (const [word, day] of Object.entries(WEEKDAY_WORDS)) PHRASES.set(word, `wd${day}`);
for (const [from, to] of Object.entries(JOINED_WORDS)) PHRASES.set(from, to);

/** Longest phrase in words, so the greedy matcher knows how far to look ahead. */
const MAX_PHRASE_WORDS = Math.max(...[...PHRASES.keys()].map((key) => key.split(" ").length));

/**
 * Greedy left-to-right phrase folding over the normalized tokens: the longest known phrase at each
 * position wins, so «سه شنبه» becomes the weekday token before «سه» could become `3`, and «بیست و
 * یکم» becomes `21` before «یکم» could become `1`.
 */
export function foldPhrases(normalized: string): string {
    if (normalized === "") return normalized;
    const tokens = normalized.split(" ");
    const out: string[] = [];
    let i = 0;
    while (i < tokens.length) {
        let matched = false;
        for (let size = Math.min(MAX_PHRASE_WORDS, tokens.length - i); size > 0; size -= 1) {
            const phrase = tokens.slice(i, i + size).join(" ");
            const replacement = PHRASES.get(phrase);
            if (replacement !== undefined) {
                out.push(replacement);
                i += size;
                matched = true;
                break;
            }
        }
        if (!matched) {
            out.push(tokens[i]);
            i += 1;
        }
    }
    return out.join(" ");
}

/** {@link normalizeText} then {@link foldPhrases}: the canonical string every grammar rule reads. */
export function canonicalize(raw: string): string {
    return foldPhrases(normalizeText(raw));
}
