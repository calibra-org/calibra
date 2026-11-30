/**
 * Persian-aware text folding for search. Shoppers and merchants type the same word many ways: Arabic
 * yeh / kaf instead of the Persian letters, with or without a zero-width non-joiner, Persian or
 * Arabic-Indic digits, a tatweel, diacritics. Both the query and the indexed text are folded the
 * same way before they are compared. The API mirrors {@link SEARCH_FOLD} in SQL (`translate()`), so a
 * database match and a ranking in the browser agree.
 */

/**
 * Character folding pairs: each `from[i]` becomes `to[i]`. Characters in {@link SEARCH_DROP} are
 * removed. Kept as two equal-length strings so SQL `translate(text, from, to)` can use them as is.
 */
export const SEARCH_FOLD = {
    from: "يىكۀةأإٱ۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩",
    to: "ییکههااا01234567890123456789",
} as const;

/**
 * Characters removed before comparing: ZWNJ, ZWJ, tatweel and the Arabic diacritics (harakat,
 * tanwin, shadda, sukun, superscript alef). Persian text is written with and without them.
 */
export const SEARCH_DROP = "\u200C\u200D\u0640\u064B\u064C\u064D\u064E\u064F\u0650\u0651\u0652\u0670";

const FOLD_MAP = new Map<string, string>();
for (let i = 0; i < SEARCH_FOLD.from.length; i += 1) FOLD_MAP.set(SEARCH_FOLD.from[i]!, SEARCH_FOLD.to[i]!);
const DROP = new Set(SEARCH_DROP);

/** Folds `text` for comparison: lower case, Persian letters and ASCII digits, no ZWNJ / diacritics, single spaces. */
export function foldSearchText(text: string): string {
    let out = "";
    for (const char of text.toLowerCase()) {
        if (DROP.has(char)) continue;
        out += FOLD_MAP.get(char) ?? char;
    }
    return out.replace(/\s+/g, " ").trim();
}

/** The folded words of a query (duplicates removed, at most 6, each at most 40 characters). */
export function searchTokens(query: string): string[] {
    const words = foldSearchText(query)
        .split(" ")
        .map((word) => word.slice(0, 40))
        .filter((word) => word.length > 0);
    return [...new Set(words)].slice(0, 6);
}

/** Escapes `%`, `_` and `\` for a SQL `LIKE` pattern. */
export function escapeLike(value: string): string {
    return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}
