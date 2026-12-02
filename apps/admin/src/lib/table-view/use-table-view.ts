"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { DateFilterValue } from "#/components/ui/date-picker/types";

import { dateFilterValueToTableViewFilter } from "./date-adapter";
import { extrasIdentityKey } from "./extras-key";
import { mergeTableViewSearch } from "./merge-search";
import { parseTableViewQuery } from "./serialize";
import type { TableViewFilter, TableViewQuery, TableViewSort } from "./types";

/**
 * URL-backed state hook for a {@link TableViewQuery}. Every list page that migrates to the
 * unified TableView grammar pulls its filter / sort / pagination through this hook.
 *
 * The hook is intentionally a thin wrapper around `useSearchParams` + `history.replaceState`:
 *
 *  - Reads the current `URLSearchParams` and parses them into a `TableViewQuery` via the
 *    canonical {@link parseTableViewQuery} so the deep-link grammar matches the server's.
 *  - Writes back by re-serialising via {@link serializeTableViewQuery} and calling the native
 *    `window.history.replaceState` with the encoded query string, which Next folds into the router
 *    so `useSearchParams` re-renders the list. No server round trip: every list page renders its
 *    data on the client and its server page never reads the search params, so a `router.replace`
 *    only re-rendered the same shell on the server and held the tab / filter / sort / page change
 *    until it came back. No history pollution per keystroke (`replace`, not `push`). Params the
 *    hook doesn't own (e.g. `?sheets=`) are preserved.
 *  - Resets `page` to `1` on every predicate change. The operator never expects the page index
 *    to survive a filter toggle.
 *  - Optional `extras` carry the endpoint's bespoke top-level params (`q`, `tab`, `trashed`,
 *    etc.) — declared as a `nuqs` parser map, the hook reads + writes them alongside the
 *    TableView keys and returns typed accessors (`q`, `setQ`, `tab`, `setTab`, …).
 *
 * Consumers receive the parsed `query` plus a small set of mutators (`setFilter`, `setSort`,
 * `setPage`, …) and a `setQuery` for one-shot full-state writes.
 */
/**
 * A nuqs parser shape that includes a default value. We require callers to pass parsers built
 * with `.withDefault(...)` so we can safely read + strip default-equal values when serialising
 * the URL back. Loose typing on `parse` / `serialize` keeps the variance simple.
 */
interface ExtraParser<TValue> {
    parse(value: string): TValue | null;
    serialize(value: TValue): string;
    defaultValue: TValue;
}

type ExtraParsers = Record<string, ExtraParser<unknown>>;

type ExtraValueFor<P> = P extends ExtraParser<infer V> ? V : never;

type ExtrasValues<E extends ExtraParsers | undefined> = E extends ExtraParsers
    ? { [K in keyof E]: ExtraValueFor<E[K]> }
    : Record<string, never>;

/**
 * Setter map keyed by the same names as {@link ExtrasValues} with each entry typed as
 * `(value: ExtraValue | null) => void`. The null branch clears the URL key entirely.
 */
type ExtrasSetters<E extends ExtraParsers | undefined> = E extends ExtraParsers
    ? { [K in keyof E as `set${Capitalize<string & K>}`]: (value: ExtraValueFor<E[K]> | null) => void }
    : Record<string, never>;

export interface UseTableViewOptions<E extends ExtraParsers | undefined = undefined> {
    /** Optional initial query applied when the URL is empty. */
    initial?: Partial<TableViewQuery>;
    /**
     * Endpoint-specific top-level extras. Each entry is a `nuqs` parser. The hook reads + writes
     * the URL key alongside the TableView grammar; setters reset `page` to `1` on every change.
     *
     * @example
     * ```ts
     * const tv = useTableView({
     *     extras: {
     *         q: parseAsString.withDefault(""),
     *         trashed: parseAsBoolean.withDefault(false),
     *     },
     * });
     * tv.q;          // string
     * tv.setQ("…");  // writes ?q=… and resets page=1
     * ```
     */
    extras?: E;
}

export interface UseTableViewBase {
    query: TableViewQuery;
    /** Replace the entire query. Caller is responsible for `page: 1` on predicate changes. */
    setQuery(next: TableViewQuery): void;
    /** Replace `filter`. Resets `page` to `1`. */
    setFilter(filter: TableViewFilter[]): void;
    /** Replace `filterOr`. Resets `page` to `1`. */
    setFilterOr(filterOr: TableViewFilter[]): void;
    /** Replace `sort`. Resets `page` to `1`. */
    setSort(sort: TableViewSort[]): void;
    setPage(page: number): void;
    setLimit(limit: number): void;
    /** Adapter for a date-picker {@link DateFilterValue}: upserts a single `filter[]` on `field`. */
    upsertDateFilter(field: string, value: DateFilterValue | null): void;
    /** Clear every predicate but keep limit + sort. */
    clearFilters(): void;
}

export type UseTableViewReturn<E extends ExtraParsers | undefined = undefined> = UseTableViewBase &
    ExtrasValues<E> &
    ExtrasSetters<E> & {
        /**
         * Write several extras in one URL write. Use when two keys must move together — e.g.
         * a date range that maps to `last_order_after` + `last_order_before` — since the per-key
         * setters each capture the same render's snapshot and would clobber each other if chained.
         */
        setExtras(partial: Partial<ExtrasValues<E>>): void;
        /**
         * Clear `filter[]` + `filterOr[]` AND reset the supplied extras (to empty/default values),
         * in a single URL write. This is the correct primitive for a "Clear all filters"
         * affordance: chaining `clearFilters()` with several per-key extra setters silently fails
         * because each call captures the same stale render snapshot and the last write
         * wins, leaving every earlier change clobbered. `sort` + `limit` + any extra not listed are
         * preserved.
         */
        resetFilters(extras?: Partial<ExtrasValues<E>>): void;
        /**
         * Write a partial query (filter/filterOr/sort/limit) AND partial extras together in a
         * single URL write. The escape hatch for a state change that touches both the
         * grammar and an extra at once — e.g. a status tab that is a `filter[]=status:eq` entry
         * plus a `trashed` extra. `page` resets to `1` unless `query.page` is given.
         */
        patch(next: { query?: Partial<TableViewQuery>; extras?: Partial<ExtrasValues<E>> }): void;
    };

export function useTableView<E extends ExtraParsers | undefined = undefined>(
    options: UseTableViewOptions<E> = {},
): UseTableViewReturn<E> {
    const searchParams = useSearchParams();

    /**
     * Callers pass `initial` and `extras` as inline literals, so both are keyed by value: an
     * identity-keyed memo would re-parse the URL and hand out a new `query`, new extras and new
     * setters on every render, which re-builds every list's column defs (and remounts every cell).
     */
    const initial = useStableByKey(options.initial, JSON.stringify(options.initial ?? null));
    const extras = useStableByKey(options.extras, extrasIdentityKey(options.extras));

    const query = useMemo<TableViewQuery>(() => {
        const parsed = parseTableViewQuery(searchParams);
        if (initial !== undefined && isFreshUrl(searchParams)) {
            return { ...parsed, ...initial };
        }
        return parsed;
    }, [searchParams, initial]);

    /** Read every declared extra value once per URL. Each parser receives the raw URL string
     * (or null when absent) and yields its typed value plus the default. */
    const extraValues = useMemo<Record<string, unknown>>(() => {
        const out: Record<string, unknown> = {};
        if (extras !== undefined) {
            for (const [key, parser] of Object.entries(extras)) {
                const raw = searchParams.get(key);
                out[key] = parser.parse(raw === null ? "" : raw) ?? parser.defaultValue;
            }
        }
        return out;
    }, [searchParams, extras]);

    /**
     * The render's snapshot, read by every mutator. Mutators therefore keep one identity for the
     * life of the page (they are deps of the lists' column memos), while still composing on the
     * state of the last committed render — exactly what the closure-captured versions did.
     */
    const latest = useRef({ query, extraValues, extras, searchParams });
    useLayoutEffect(() => {
        latest.current = { query, extraValues, extras, searchParams };
    });

    /** Single write path: re-encode the TableView wire keys + declared extras via
     * {@link mergeTableViewSearch}, which carries every param this hook doesn't own (e.g. the
     * `?sheets=` stack) through untouched. Empty / default extras are stripped so the URL stays clean. */
    const writeAll = useCallback((nextQuery: TableViewQuery, nextExtras: Record<string, unknown>) => {
        const { searchParams: params, extras: parsers } = latest.current;
        const qs = mergeTableViewSearch(params, nextQuery, nextExtras, parsers);
        /** The browser's own path keeps the locale prefix (`/en/…`) that the next-intl pathname strips. */
        const path = window.location.pathname;
        window.history.replaceState(null, "", qs.length === 0 ? path : `${path}?${qs}`);
    }, []);

    const writeQuery = useCallback((next: TableViewQuery) => writeAll(next, latest.current.extraValues), [writeAll]);

    const setQuery = useCallback((next: TableViewQuery) => writeQuery(next), [writeQuery]);

    const setFilter = useCallback(
        (filter: TableViewFilter[]) => writeQuery({ ...latest.current.query, filter, page: 1 }),
        [writeQuery],
    );

    const setFilterOr = useCallback(
        (filterOr: TableViewFilter[]) => writeQuery({ ...latest.current.query, filterOr, page: 1 }),
        [writeQuery],
    );

    const setSort = useCallback((sort: TableViewSort[]) => writeQuery({ ...latest.current.query, sort, page: 1 }), [writeQuery]);

    const setPage = useCallback((page: number) => writeQuery({ ...latest.current.query, page }), [writeQuery]);

    const setLimit = useCallback((limit: number) => writeQuery({ ...latest.current.query, limit, page: 1 }), [writeQuery]);

    const upsertDateFilter = useCallback(
        (field: string, value: DateFilterValue | null) => {
            const current = latest.current.query;
            const remaining = current.filter.filter((f) => f.field !== field);
            if (value === null) {
                writeQuery({ ...current, filter: remaining, page: 1 });
                return;
            }
            const mapped = dateFilterValueToTableViewFilter(field, value);
            if (mapped === null) {
                writeQuery({ ...current, filter: remaining, page: 1 });
                return;
            }
            writeQuery({ ...current, filter: [...remaining, mapped], page: 1 });
        },
        [writeQuery],
    );

    const clearFilters = useCallback(
        () => writeQuery({ ...latest.current.query, filter: [], filterOr: [], page: 1 }),
        [writeQuery],
    );

    /** Batched extra writer — merges `partial` into the current extras and writes once, so keys
     * that must move together don't race through separate URL writes. */
    const setExtras = useCallback(
        (partial: Partial<ExtrasValues<E>>) =>
            writeAll(
                { ...latest.current.query, page: 1 },
                { ...latest.current.extraValues, ...(partial as Record<string, unknown>) },
            ),
        [writeAll],
    );

    const resetFilters = useCallback(
        (next: Partial<ExtrasValues<E>> = {}) =>
            writeAll(
                { ...latest.current.query, filter: [], filterOr: [], page: 1 },
                { ...latest.current.extraValues, ...(next as Record<string, unknown>) },
            ),
        [writeAll],
    );

    const patch = useCallback(
        (next: { query?: Partial<TableViewQuery>; extras?: Partial<ExtrasValues<E>> }) =>
            writeAll(
                { ...latest.current.query, page: 1, ...next.query },
                { ...latest.current.extraValues, ...((next.extras ?? {}) as Record<string, unknown>) },
            ),
        [writeAll],
    );

    /** Build the typed `setX` mutators for each declared extra. Each setter merges into the
     * current extras map then writes both the query and the extras in one URL write, so
     * back-to-back filter toggles don't race on URL state. */
    const extraSetters = useMemo<Record<string, (value: unknown) => void>>(() => {
        const out: Record<string, (value: unknown) => void> = {};
        if (extras !== undefined) {
            for (const key of Object.keys(extras)) {
                const setterName = `set${key.charAt(0).toUpperCase()}${key.slice(1)}`;
                out[setterName] = (value: unknown) => {
                    writeAll({ ...latest.current.query, page: 1 }, { ...latest.current.extraValues, [key]: value });
                };
            }
        }
        return out;
    }, [extras, writeAll]);

    /** One object per URL, so pages that list `tv` as a dependency only re-run when the URL moves. */
    return useMemo(
        () =>
            ({
                query,
                setQuery,
                setFilter,
                setFilterOr,
                setSort,
                setPage,
                setLimit,
                upsertDateFilter,
                clearFilters,
                setExtras,
                resetFilters,
                patch,
                ...(extraValues as ExtrasValues<E>),
                ...(extraSetters as ExtrasSetters<E>),
            }) as unknown as UseTableViewReturn<E>,
        [
            query,
            extraValues,
            extraSetters,
            setQuery,
            setFilter,
            setFilterOr,
            setSort,
            setPage,
            setLimit,
            upsertDateFilter,
            clearFilters,
            setExtras,
            resetFilters,
            patch,
        ],
    );
}

/**
 * Returns the first `value` seen for `key`, and only adopts a new one when `key` changes — a
 * value-keyed stand-in for an identity-keyed memo when callers pass fresh literals every render.
 */
function useStableByKey<T>(value: T, key: string): T {
    const [held, setHeld] = useState(() => ({ key, value }));
    if (held.key !== key) {
        setHeld({ key, value });
        return value;
    }
    return held.value;
}

/** True when the URL has no TableView-shaped params yet — used to honour `initial` once on mount. */
function isFreshUrl(params: URLSearchParams): boolean {
    return (
        params.get("page") === null &&
        params.get("limit") === null &&
        params.getAll("filter[]").length === 0 &&
        params.getAll("filterOr[]").length === 0 &&
        params.getAll("sort[]").length === 0
    );
}
