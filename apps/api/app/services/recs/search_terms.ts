import cache from "@adonisjs/cache/services/main";
import logger from "@adonisjs/core/services/logger";

import { CacheKeys, CacheTags } from "#services/cache_keys";
import { foldSearchText } from "#services/search/text";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The shop's searches, aggregated (`docs/recommendations.md` §3.4 W14, §5.2, §5.5, §6.10; P2.3).
 *
 * - **Collection.** `GET /products?search=` records its folded query once per first page
 *   (`recordSearch`), with whether it found anything, into `search_terms_daily` (Tehran day × term).
 *   No visitor, session, customer or address is stored or linked: a row is a count.
 * - **Never personal data.** A query is dropped before it is stored when it has 7 or more digits (phone
 *   numbers, national ids, card numbers), an `@` (emails), or is longer than 64 characters after folding.
 * - **"Most searched" chips** on the no-results page (`popularSearchTerms`): only terms searched at least
 *   {@link POPULAR_MIN_SEARCHES} times on {@link POPULAR_MIN_DAYS} or more distinct days in 30 days
 *   whose latest day found results. Breadth, not volume: one client repeating a query in a burst never
 *   plants a chip. "Found" means every word of the folded query is in a first-page result's name or
 *   slug (`coversEveryWord`), not merely that the engine returned something: the engine drops trailing
 *   words until something matches, so `<real word> <spam>` would otherwise count as found.
 * - **The merchant's view** (`topSearchTerms`): the most searched terms of the window with how often they
 *   found nothing (the catalog's gaps).
 */

/** The longest stored term (characters, after folding). */
export const MAX_TERM_LENGTH = 64;
/** A query with this many digits or more is never stored (phone numbers, ids). */
export const MAX_TERM_DIGITS = 7;
/** A term needs this many searches in the window before shoppers see it as a suggestion. */
export const POPULAR_MIN_SEARCHES = 5;
/** ... on at least this many distinct shop days (breadth, not one burst). */
export const POPULAR_MIN_DAYS = 3;
/** The suggestion window. */
export const POPULAR_WINDOW_DAYS = 30;

/**
 * Whether every word of a stored term appears in one of the results' texts (folded names and slugs):
 * the query found what it asked for, not a partial match the engine fell back to.
 */
export function coversEveryWord(term: string, texts: ReadonlyArray<string>): boolean {
    const words = term.split(/\s+/).filter((word) => word.length > 0);
    if (words.length === 0 || texts.length === 0) return false;
    const folded = texts.map((text) => foldSearchText(text));
    return words.every((word) => folded.some((text) => text.includes(word)));
}

/** The stored form of a shopper's query, or `null` when it must not be stored (§5.5). */
export function storableTerm(raw: unknown): string | null {
    if (typeof raw !== "string" && typeof raw !== "number") return null;
    const folded = foldSearchText(String(raw));
    if (folded.length < 2 || folded.length > MAX_TERM_LENGTH) return null;
    if (folded.includes("@")) return null;
    if ((folded.match(/\d/g) ?? []).length >= MAX_TERM_DIGITS) return null;
    return folded;
}

/**
 * Count one search of the current shop (request transaction, RLS). Best effort: a failure is logged and
 * never breaks the search (it runs in a savepoint, so the request transaction stays usable).
 */
export async function recordSearch(
    raw: unknown,
    results: ReadonlyArray<string>,
    now: Date = new Date(),
): Promise<void> {
    const term = storableTerm(raw);
    if (term === null) return;
    const found = coversEveryWord(term, results);
    try {
        await currentTrx().transaction(async (savepoint) => {
            await savepoint.rawQuery(
                `INSERT INTO search_terms_daily (tenant_id, day, term, searches, zero_results)
                 VALUES (?, (?::timestamptz AT TIME ZONE 'Asia/Tehran')::date, ?, 1, ?)
                 ON CONFLICT (tenant_id, day, term) DO UPDATE SET
                    searches = search_terms_daily.searches + 1,
                    zero_results = search_terms_daily.zero_results + EXCLUDED.zero_results`,
                [String(currentTenantId()), now, term, found ? 0 : 1],
            );
        });
    } catch (error) {
        logger.warn({ err: error }, "search terms: could not record a search");
    }
}

export interface PopularTerm {
    term: string;
    searches: number;
}

/** The shop's popular terms (uncached; see {@link popularSearchTerms}). */
export async function loadPopularTerms(limit: number, now: Date = new Date()): Promise<PopularTerm[]> {
    const result = await currentTrx().rawQuery<{ rows: Array<{ term: string; searches: string | number }> }>(
        `WITH window_rows AS (
             SELECT term, day, searches, zero_results FROM search_terms_daily
              WHERE tenant_id = ? AND day >= (?::timestamptz AT TIME ZONE 'Asia/Tehran')::date - ${POPULAR_WINDOW_DAYS}
         ), latest AS (
             SELECT DISTINCT ON (term) term, searches > zero_results AS found
               FROM window_rows ORDER BY term, day DESC
         )
         SELECT w.term, sum(w.searches) AS searches
           FROM window_rows w JOIN latest l ON l.term = w.term
          WHERE l.found
       GROUP BY w.term
         HAVING sum(w.searches) >= ${POPULAR_MIN_SEARCHES} AND count(DISTINCT w.day) >= ${POPULAR_MIN_DAYS}
       ORDER BY sum(w.searches) DESC, w.term ASC
          LIMIT ?`,
        [String(currentTenantId()), now, limit],
    );
    return result.rows.map((row) => ({ term: row.term, searches: Number(row.searches) }));
}

/**
 * The popular terms the no-results page suggests, cached an hour per shop (an aggregate that moves
 * slowly; every search would otherwise bust it). Tagged with the catalog so a shop-wide purge clears it.
 */
export async function popularSearchTerms(limit: number): Promise<PopularTerm[]> {
    const tenantId = currentTenantId();
    return cache.getOrSet({
        key: CacheKeys.recs.popularSearchTerms(tenantId, limit),
        ttl: "1h",
        tags: [CacheTags.catalogProducts(tenantId)],
        factory: () => loadPopularTerms(limit),
    });
}

export interface SearchTermRow {
    term: string;
    searches: number;
    zero_results: number;
    last_day: string;
}

export interface SearchTermsReport {
    range: { from: string; to: string };
    totals: { searches: number; zero_results: number; terms: number };
    data: SearchTermRow[];
}

/**
 * The merchant's view (§6.10, P2.3): the window's most searched terms (shop days `from`..`to`,
 * inclusive) with how often each found nothing, and the window's totals. Aggregates only.
 */
export async function computeSearchTermsReport(range: { from: string; to: string }, limit = 30): Promise<SearchTermsReport> {
    const tenant = String(currentTenantId());
    const rows = await currentTrx().rawQuery<{
        rows: Array<{ term: string; searches: string | number; zero_results: string | number; last_day: string }>;
    }>(
        `SELECT term, sum(searches) AS searches, sum(zero_results) AS zero_results, max(day)::text AS last_day
           FROM search_terms_daily
          WHERE tenant_id = ? AND day BETWEEN ?::date AND ?::date
       GROUP BY term
       ORDER BY sum(searches) DESC, term ASC
          LIMIT ?`,
        [tenant, range.from, range.to, limit],
    );
    const totals = await currentTrx().rawQuery<{
        rows: Array<{ searches: string | number | null; zero_results: string | number | null; terms: string | number }>;
    }>(
        `SELECT sum(searches) AS searches, sum(zero_results) AS zero_results, count(DISTINCT term) AS terms
           FROM search_terms_daily
          WHERE tenant_id = ? AND day BETWEEN ?::date AND ?::date`,
        [tenant, range.from, range.to],
    );
    const total = totals.rows[0];
    return {
        range: { from: range.from, to: range.to },
        totals: {
            searches: Number(total?.searches ?? 0),
            zero_results: Number(total?.zero_results ?? 0),
            terms: Number(total?.terms ?? 0),
        },
        data: rows.rows.map((row) => ({
            term: row.term,
            searches: Number(row.searches),
            zero_results: Number(row.zero_results),
            last_day: row.last_day,
        })),
    };
}
