import { iconsMatchingKeyword } from "../category-icons";

/**
 * The text folding search runs on both sides of a comparison. The admin passes `foldSearchText`
 * from `@raayti/links` (Persian-aware: Arabic yeh / kaf, ZWNJ, digits, diacritics), so the icon
 * search folds exactly like every other admin search; injected so this package needs no dependency.
 */
export type FoldText = (text: string) => string;

/** What search knows about one icon, before folding. */
export interface IconSearchSource {
    name: string;
    /** Lucide's English tags. */
    tags: readonly string[];
    /** Curated Persian words. */
    keywords: readonly string[];
    /** Titles (fa + en) of the categories the icon sits in. */
    categories: readonly string[];
}

interface IconSearchEntry {
    name: string;
    /** The name folded with hyphens as spaces ("gamepad 2"). */
    text: string;
    words: readonly string[];
    tags: readonly string[];
    keywords: readonly string[];
    categories: readonly string[];
}

export interface IconSearchIndex {
    entries: readonly IconSearchEntry[];
    names: ReadonlySet<string>;
    fold: FoldText;
}

/** Folds an icon query or field with `fold`, reading `-` / `_` as a space ("gamepad-2" = "gamepad 2"). */
export function foldIconQuery(text: string, fold: FoldText): string {
    return fold(text.replace(/[-_]+/g, " "));
}

export function buildIconSearchIndex(sources: readonly IconSearchSource[], fold: FoldText): IconSearchIndex {
    const foldField = (text: string) => foldIconQuery(text, fold);
    const entries = sources.map(({ name, tags, keywords, categories }) => {
        const text = foldField(name);
        return {
            name,
            text,
            words: text.split(" "),
            tags: tags.map(foldField),
            keywords: keywords.map(foldField),
            categories: categories.map(foldField),
        };
    });
    return { entries, names: new Set(sources.map((source) => source.name)), fold };
}

/** How strongly one query word hits one field. 0 = no hit. */
function phraseScore(phrases: readonly string[], token: string, exact: number, prefix: number, contains: number): number {
    let best = 0;
    for (const phrase of phrases) {
        if (phrase === token) return exact;
        for (const word of phrase.split(" ")) {
            if (word === token) best = Math.max(best, exact - 5);
            else if (word.startsWith(token)) best = Math.max(best, prefix);
        }
        if (contains > 0 && token.length >= 3 && phrase.includes(token)) best = Math.max(best, contains);
    }
    return best;
}

function tokenScore(entry: IconSearchEntry, token: string): number {
    let name = 0;
    for (const word of entry.words) {
        if (word === token) name = Math.max(name, 60);
        else if (word.startsWith(token)) name = Math.max(name, 45);
    }
    if (name === 0 && entry.text.replace(/ /g, "").includes(token)) name = 30;
    return Math.max(
        name,
        phraseScore(entry.keywords, token, 58, 42, 36),
        phraseScore(entry.tags, token, 35, 25, 10),
        phraseScore(entry.categories, token, 18, 14, 0),
    );
}

/**
 * The picker's search. Every query word must hit the icon's name, its Persian keywords, lucide's
 * tags or its categories' titles; the score sums the best hit per word, plus a bonus when the whole
 * query is the name, starts it, or is a word of the shared category vocabulary that names this icon
 * («گوشی» → `smartphone` first). Persian-aware (the index's {@link FoldText}); hyphens and
 * spaces are alike. Ties go to the shorter name, then alphabetical.
 * An empty query returns nothing: the picker shows its browse view instead.
 */
export function searchIcons(index: IconSearchIndex, query: string): string[] {
    const folded = foldIconQuery(query, index.fold);
    if (folded === "") return [];
    const tokens = [...new Set(folded.split(" "))];
    const vocabulary = iconsMatchingKeyword(query);
    const scored: { name: string; score: number }[] = [];
    for (const entry of index.entries) {
        let score = 0;
        let all = true;
        for (const token of tokens) {
            const hit = tokenScore(entry, token);
            if (hit === 0) {
                all = false;
                break;
            }
            score += hit;
        }
        const rank = vocabulary.indexOf(entry.name);
        if (!all && rank === -1) continue;
        if (entry.text === folded) score += 200;
        else if (entry.text.startsWith(folded)) score += 80;
        if (rank !== -1) score += 150 - rank;
        if (entry.keywords.includes(folded)) score += 60;
        scored.push({ name: entry.name, score });
    }
    scored.sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name));
    return scored.map((hit) => hit.name);
}
