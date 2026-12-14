import { escapeLike, SEARCH_DROP, SEARCH_FOLD, searchAlternates } from "@raayti/links";

/**
 * SQL fold search: the Postgres twin of the folding the browser ranks with (`@raayti/links`
 * `SEARCH_FOLD` / `SEARCH_DROP`). `translate()` folds Arabic yeh / kaf, digits and the dropped marks
 * so «كتاب» and «کتاب» match the same rows. Used by the link kinds and the admin lists that search
 * without a Meilisearch index (posts). `expression` is always trusted SQL, never operator input.
 */

const FOLD_FROM = SEARCH_FOLD.from + SEARCH_DROP;
const FOLD_TO = SEARCH_FOLD.to;

/** `translate(lower(<expr>), from, to)`: the SQL twin of `foldSearchText`. */
export function foldSql(expression: string): string {
    return `translate(lower(coalesce(${expression}, '')), '${FOLD_FROM}', '${FOLD_TO}')`;
}

/** Every token must appear in `expression` (folded), in any of its spellings (`searchAlternates`). */
export function tokenClauses(expression: string, tokens: string[]): { sql: string; bindings: string[] } {
    const folded = foldSql(expression);
    const groups = tokens.map((token) => searchAlternates(token));
    return {
        sql: groups.map((group) => `(${group.map(() => `${folded} like ?`).join(" or ")})`).join(" and "),
        bindings: groups.flat().map((spelling) => `%${escapeLike(spelling)}%`),
    };
}
