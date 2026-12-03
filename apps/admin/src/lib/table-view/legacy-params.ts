"use client";

import { useEffect, useRef } from "react";

import { parseTableViewQuery, serializeTableViewQuery } from "./serialize";
import type { TableViewFilter } from "./types";

/**
 * How one list reads its old bookmarked params: legacy key → the grammar filter it means. A
 * resolver gets the raw value and returns the filter (or `null` to drop a value it cannot use).
 * It may be async when the old param named a record by something other than its id (a coupon code).
 */
export type LegacyParamSpec = Record<string, (raw: string) => TableViewFilter | null | Promise<TableViewFilter | null>>;

/**
 * Rewrite a list URL's legacy params (`?product=12`, `?customer_id=7`, `?class=3`) into the TableView
 * grammar: each becomes a `filter[]` entry (replacing any entry on the same field), the legacy key is
 * dropped and every other param is kept. Returns the next query string without `?`, or `null` when the
 * URL holds none of the spec's keys (nothing to do).
 */
export async function translateLegacyListParams(search: string, spec: LegacyParamSpec): Promise<string | null> {
    const params = new URLSearchParams(search);
    const keys = Object.keys(spec).filter((key) => params.has(key));
    if (keys.length === 0) return null;

    const query = parseTableViewQuery(params);
    let filter = query.filter;
    for (const key of keys) {
        const raw = params.get(key) ?? "";
        const translated = raw.trim().length === 0 ? null : await spec[key]!(raw.trim());
        if (translated !== null) filter = [...filter.filter((f) => f.field !== translated.field), translated];
    }

    const next = new URLSearchParams();
    const owned = new Set(["page", "limit", "filter[]", "filterOr[]", "sort[]", ...keys]);
    for (const [key, value] of params) if (!owned.has(key)) next.append(key, value);
    for (const [key, value] of serializeTableViewQuery({ ...query, filter, page: 1 })) next.append(key, value);
    return next.toString();
}

/** Reads one positive integer id, else `null` (a legacy `?product=abc` is dropped, not passed on). */
export function legacyId(field: string): (raw: string) => TableViewFilter | null {
    return (raw) => {
        const id = Number(raw);
        return Number.isSafeInteger(id) && id > 0 ? { field, op: "in", value: [id] } : null;
    };
}

/**
 * Translate a list's legacy params once, on load, with `history.replaceState` (Back never returns to
 * the old URL, and `useTableView` re-reads the rewritten params). Old bookmarks and links from
 * before the grammar keep opening the list they meant instead of the whole list.
 */
export function useLegacyListParams(spec: LegacyParamSpec): void {
    const specRef = useRef(spec);
    useEffect(() => {
        let cancelled = false;
        void translateLegacyListParams(window.location.search, specRef.current).then((next) => {
            if (cancelled || next === null) return;
            const path = window.location.pathname;
            /** `null` state, like `useTableView`: Next folds a foreign `replaceState` into its router so `useSearchParams` re-reads. */
            window.history.replaceState(null, "", next.length === 0 ? path : `${path}?${next}`);
        });
        return () => {
            cancelled = true;
        };
    }, []);
}
