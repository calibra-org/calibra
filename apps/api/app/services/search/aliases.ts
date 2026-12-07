import {
    escapeLike,
    foldSearchText as foldLinkText,
    SEARCH_DROP,
    SEARCH_FOLD,
    searchAlternates,
    searchTokens,
} from "@raayti/links";

import { foldSearchText } from "./text.js";

/**
 * Cross-script spellings for the storefront search, from the same alias groups the admin picker and
 * the MCP search use (`@raayti/links` `searchAlternates`): «آیفون» finds a product named "iPhone 16"
 * and "samsung" finds «گوشی سامسونگ». Folding alone cannot bridge two scripts.
 *
 * **Meilisearch: index-side, not query expansion.** Each document carries the other-script spellings
 * of the words it holds (`name_aliases` from its names and slugs, `term_aliases` from its brands,
 * categories and tags; `aliases` on taxonomy documents). Chosen over Meilisearch `synonyms` and over
 * rewriting the query because:
 *  - prefix search keeps working while the shopper types («آیفو» already reaches "iPhone"), which
 *    synonyms and a rewritten query (whole words only) cannot do;
 *  - the alias fields sit below the text the merchant wrote in `searchableAttributes`, so on equal
 *    words / typos / proximity a product whose own name holds the typed spelling still ranks first;
 *  - a document only gains spellings it lacks, so a bilingual name adds nothing and word-frequency
 *    statistics stay honest;
 *  - the query sent to the engine is unchanged (no OR explosion, no extra latency).
 * The cost is a `search:reindex` whenever the alias groups change.
 *
 * **Postgres fallback: query-side.** Every query word must appear (folded) in one translation's name
 * or slug in any of its spellings ({@link queryAlternates}), the same rule as the admin picker.
 */

/** At most this many alias spellings per document field (a long name cannot bloat its document). */
const MAX_ALIASES = 32;

/** The alias-group key of a storefront-folded word (the links folding drops what ours turns into a space). */
function groupKey(word: string): string {
    return foldLinkText(word).replace(/\s+/g, "");
}

/**
 * The other-script spellings of the words in `texts` (already folded with `foldSearchText`) that the
 * texts do not already hold. Adjacent word pairs are tried joined too, so «مک بوک» (written with a
 * half-space, folded to two words) still answers "macbook".
 */
export function aliasSpellings(texts: readonly string[]): string[] {
    const present = new Set<string>();
    const candidates: string[] = [];
    for (const text of texts) {
        const words = text.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== "");
        for (const word of words) present.add(groupKey(word));
        const keys = [...words.map(groupKey), ...words.slice(1).map((word, i) => groupKey(words[i]!) + groupKey(word))];
        for (const key of keys) {
            const spellings = searchAlternates(key);
            if (spellings.length > 1) candidates.push(...spellings);
        }
    }
    const out = new Set<string>();
    for (const spelling of candidates) {
        if (present.has(spelling)) continue;
        out.add(foldSearchText(spelling));
        if (out.size >= MAX_ALIASES) break;
    }
    return [...out].filter((value) => value !== "");
}

/**
 * The Postgres fallback's word groups for a raw query: each query word (links-folded, at most six)
 * with its other-script spellings, itself first. `null` when no word has another spelling, so the
 * caller keeps its plain substring match alone.
 */
export function queryAlternates(raw: unknown): string[][] | null {
    if (typeof raw !== "string" && typeof raw !== "number") return null;
    const groups = searchTokens(String(raw)).map((token) => searchAlternates(token));
    return groups.some((group) => group.length > 1) ? groups : null;
}

const FOLD_FROM = SEARCH_FOLD.from + SEARCH_DROP;

/** `translate(lower(<column>), …)`: the SQL twin of the links folding the query words went through. */
function foldSql(column: string): string {
    return `translate(lower(coalesce(${column}, '')), '${FOLD_FROM}', '${SEARCH_FOLD.to}')`;
}

/**
 * A `WHERE` fragment: every word group matches one of `columns` (folded) in one of its spellings,
 * with `%`, `_` and backslash in a spelling matched literally. `columns` are trusted SQL identifiers.
 */
export function alternatesSql(columns: readonly string[], groups: readonly string[][]): { sql: string; bindings: string[] } {
    const folded = columns.map(foldSql);
    const bindings: string[] = [];
    const clauses = groups.map((group) => {
        const ors: string[] = [];
        for (const spelling of group) {
            for (const column of folded) {
                ors.push(`${column} LIKE ?`);
                bindings.push(`%${escapeLike(spelling)}%`);
            }
        }
        return `(${ors.join(" OR ")})`;
    });
    return { sql: clauses.join(" AND "), bindings };
}
