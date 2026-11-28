/**
 * The operator panels' command-palette matcher: forgiving, bilingual search over short labels.
 * Framework-neutral; shared by the admin and the platform console palettes.
 *
 * - Text is folded before comparison: case, combining marks, Arabic letter forms → Persian
 *   (ي → ی, ك → ک, ة → ه, hamza seats), tatweel dropped, ZWNJ read as a word break, Persian and
 *   Arabic-Indic digits → ASCII. Each folded character remembers its source index, so matches can be
 *   marked in the label exactly as shown.
 * - A query word matches when its letters appear in order. Among all alignments the best one wins:
 *   letters at word starts and runs of consecutive letters score highest, so "np" ranks
 *   "New product" above a label with an n and a p scattered through it.
 * - Every query word must match, either in the title (marked) or in one of the item's other names
 *   (English label, synonyms, an SKU) at a word start, which scores a little lower and marks nothing.
 */

/** A folded string plus, per folded character, its index in the source. */
export interface Folded {
    text: string;
    from: number[];
}

const FOLD: Record<string, string> = {
    ي: "ی",
    ى: "ی",
    ئ: "ی",
    ك: "ک",
    ة: "ه",
    ۀ: "ه",
    أ: "ا",
    إ: "ا",
    آ: "ا",
    ٱ: "ا",
    ؤ: "و",
    ـ: "",
    "‌": " ",
    "‍": "",
    "‎": "",
    "‏": "",
};
for (let digit = 0; digit < 10; digit++) {
    FOLD[String.fromCharCode(0x06f0 + digit)] = String(digit);
    FOLD[String.fromCharCode(0x0660 + digit)] = String(digit);
}

const MARK = /\p{M}/u;
const cache = new Map<string, Folded>();
const CACHE_MAX = 3000;

/** Folds `source` for matching. Cached — labels are folded once, not on every keystroke. */
export function fold(source: string): Folded {
    const hit = cache.get(source);
    if (hit !== undefined) return hit;
    let text = "";
    const from: number[] = [];
    for (let i = 0; i < source.length; i++) {
        const ch = source[i] as string;
        let out = FOLD[ch];
        if (out === undefined) {
            out = "";
            for (const part of ch.normalize("NFKD")) {
                if (MARK.test(part)) continue;
                out += FOLD[part] ?? part.toLowerCase();
            }
        }
        for (const part of out) {
            text += part;
            from.push(i);
        }
    }
    const folded = { text, from };
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(source, folded);
    return folded;
}

const BOUNDARY = /[\s\-_/.,:;&()|'"«»،؛#]/;
const isBoundary = (ch: string | undefined) => ch === undefined || BOUNDARY.test(ch);

/** The folded words of a query. */
export function terms(query: string): string[] {
    return fold(query.trim())
        .text.split(/\s+/)
        .filter((word) => word.length > 0);
}

const MATCH = 1;
const WORD_START = 2;
const FIRST = 1;
const RUN = 2;
const NONE = -1;

/**
 * Best in-order alignment of `term` inside `text`, or `null`. Dynamic programming in O(m·n): for
 * every term letter, a running best over the earlier non-adjacent positions stands in for "any gap".
 */
function align(term: string, text: string): { score: number; at: number[] } | null {
    const m = term.length;
    const n = text.length;
    if (m === 0 || m > n) return null;
    let k = 0;
    for (let j = 0; j < n && k < m; j++) if (text[j] === term[k]) k++;
    if (k < m) return null;

    const bonus = (j: number) => MATCH + (isBoundary(text[j - 1]) ? WORD_START : 0) + (j === 0 ? FIRST : 0);
    const score: number[][] = Array.from({ length: m }, () => Array.from({ length: n }, () => NONE));
    const back: number[][] = Array.from({ length: m }, () => Array.from({ length: n }, () => -1));
    for (let j = 0; j < n; j++) if (text[j] === term[0]) score[0]![j] = bonus(j);

    for (let i = 1; i < m; i++) {
        const prev = score[i - 1]!;
        let gapBest = NONE;
        let gapAt = -1;
        for (let j = 1; j < n; j++) {
            if (j >= 2 && prev[j - 2]! > gapBest) {
                gapBest = prev[j - 2]!;
                gapAt = j - 2;
            }
            if (text[j] !== term[i]) continue;
            const adjacent = prev[j - 1]!;
            const viaRun = adjacent === NONE ? NONE : adjacent + RUN;
            if (viaRun === NONE && gapAt < 0) continue;
            if (viaRun >= gapBest) {
                score[i]![j] = viaRun + bonus(j);
                back[i]![j] = j - 1;
            } else {
                score[i]![j] = gapBest + bonus(j);
                back[i]![j] = gapAt;
            }
        }
    }

    let best = NONE;
    let end = -1;
    for (let j = 0; j < n; j++) {
        if (score[m - 1]![j]! > best) {
            best = score[m - 1]![j]!;
            end = j;
        }
    }
    if (end < 0) return null;
    const at = Array.from({ length: m }, () => 0);
    for (let i = m - 1, j = end; i >= 0; i--) {
        at[i] = j;
        j = back[i]![j]!;
    }
    return { score: best, at };
}

/** What a word of an alternative name is worth: 1 at a word start, 0.6 inside a word, else 0. */
function inWords(term: string, text: string): number {
    let at = text.indexOf(term);
    let found = 0;
    while (at !== -1) {
        if (isBoundary(text[at - 1])) return 1;
        found = 0.6;
        at = text.indexOf(term, at + 1);
    }
    return found;
}

/** Highest possible alignment score for a term of this length (every letter a run at a word start). */
const perfect = (term: string) => term.length * (MATCH + WORD_START + RUN) + FIRST - RUN;

/** Anything the matcher can rank. */
export interface Searchable {
    title: string;
    /** Other names that find it without being shown (English label, synonyms, an SKU, an email). */
    alt?: readonly string[];
}

export interface Match {
    /** 0 (barely) to a little over 1 (every word an exact prefix). */
    score: number;
    /** Character indices in `title` to emphasise. */
    marks: number[];
}

/** How `item` matches the query `words`, or `null` when any word matches nothing. */
export function match(item: Searchable, words: readonly string[]): Match | null {
    if (words.length === 0) return { score: 0, marks: [] };
    const title = fold(item.title);
    const alts = (item.alt ?? []).map((alt) => fold(alt).text);
    let total = 0;
    const marks = new Set<number>();
    for (const word of words) {
        let best = 0;
        let bestMarks: number[] | null = null;
        const inTitle = align(word, title.text);
        if (inTitle !== null) {
            best = inTitle.score / perfect(word);
            if (title.text.startsWith(word)) best += 0.25;
            bestMarks = inTitle.at;
        }
        for (const alt of alts) {
            const value = inWords(word, alt) * 0.8;
            if (value > best) {
                best = value;
                bestMarks = [];
            }
        }
        if (bestMarks === null) return null;
        total += best;
        for (const at of bestMarks) marks.add(title.from[at] as number);
    }
    return { score: total / words.length, marks: [...marks].toSorted((a, b) => a - b) };
}

/**
 * Below this a match is letters scattered across unrelated words ("ord" in "Dashboard") — noise
 * that buries the real hits, so {@link rank} drops it.
 */
export const MIN_SCORE = 0.4;

/**
 * Ranks `items` against `query`, best first; drops non-matches and matches under {@link MIN_SCORE}. `boost(item)` in `[0, 1)` — recent,
 * frequent use — lifts a match by at most half: it reorders matches but never revives a miss. Ties
 * keep input order. An empty query returns every item in input order with no marks.
 */
export function rank<T extends Searchable>(
    items: readonly T[],
    query: string,
    boost?: (item: T) => number,
): { item: T; match: Match }[] {
    const words = terms(query);
    const scored: { item: T; match: Match; score: number; order: number }[] = [];
    items.forEach((item, order) => {
        const found = match(item, words);
        if (found === null || (words.length > 0 && found.score < MIN_SCORE)) return;
        scored.push({ item, match: found, score: found.score * (1 + 0.5 * (boost?.(item) ?? 0)), order });
    });
    if (words.length > 0) scored.sort((a, b) => b.score - a.score || a.order - b.order);
    return scored.map(({ item, match: m }) => ({ item, match: m }));
}
