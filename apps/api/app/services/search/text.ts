/**
 * Text folding shared by indexing and querying, so the same word typed with an Arabic keyboard, with
 * diacritics, with a half-space or with Persian digits finds what the merchant wrote. Pure.
 *
 *  - Arabic yeh / kaf / teh marbuta / alef variants → their Persian forms.
 *  - Diacritics (harakat, superscript alef) and tatweel removed.
 *  - Zero-width non-joiner → a space (`می‌خواهم` ≡ `می خواهم`).
 *  - Persian and Arabic-Indic digits → ASCII (`آیفون ۱۵` ≡ `آیفون 15`).
 *  - Latin lower-cased, whitespace collapsed.
 */

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function foldSearchText(input: string | null | undefined): string {
    if (input === null || input === undefined) return "";
    let value = String(input);
    value = value
        .replaceAll("ي", "ی")
        .replaceAll("ى", "ی")
        .replaceAll("ك", "ک")
        .replaceAll("ة", "ه")
        .replaceAll("أ", "ا")
        .replaceAll("إ", "ا")
        .replaceAll("ٱ", "ا");
    value = value.replace(/[ً-ٰٟ]/g, "").replaceAll("ـ", "");
    value = value.replaceAll("‌", " ");
    value = value.replace(/[۰-۹٠-٩]/g, (digit) => {
        const persian = PERSIAN_DIGITS.indexOf(digit);
        return String(persian >= 0 ? persian : ARABIC_DIGITS.indexOf(digit));
    });
    return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The longest query sent to the search engine (characters, after folding). */
export const MAX_QUERY_LENGTH = 120;

/**
 * `ILIKE` needles for the Postgres fallback: the shopper's text as typed and folded, each capped at
 * {@link MAX_QUERY_LENGTH}, with the pattern characters `%`, `_` and `\` escaped, so a query matches
 * literally (a bare `%` or `_` is not a wildcard that scans every row) and stays short.
 */
export function likeNeedles(raw: unknown): string[] {
    if (typeof raw !== "string" && typeof raw !== "number") return [];
    const typed = String(raw).replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_LENGTH).trim();
    const values = [...new Set([typed, searchQuery(raw)].filter((value) => value !== ""))];
    return values.map((value) => `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
}

/** A user query ready for the engine: folded and capped; `""` when nothing searchable is left. */
export function searchQuery(raw: unknown): string {
    if (typeof raw !== "string" && typeof raw !== "number") return "";
    return foldSearchText(String(raw)).slice(0, MAX_QUERY_LENGTH).trim();
}
