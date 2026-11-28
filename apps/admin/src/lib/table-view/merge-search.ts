import { serializeTableViewQuery } from "./serialize";
import type { TableViewQuery } from "./types";

/** The URL keys the TableView grammar itself owns. */
export const TABLE_VIEW_WIRE_KEYS = ["page", "limit", "filter[]", "filterOr[]", "sort[]"] as const;

/** Minimal parser surface {@link mergeTableViewSearch} needs for an extra (matches a `nuqs` parser with a default). */
export interface TableViewExtraSerializer {
    serialize(value: never): string;
    defaultValue: unknown;
}

/**
 * Build the next query string for a `useTableView` write.
 *
 * The hook only owns the TableView wire keys plus the extras it was configured with. Every other
 * key on the current URL — most importantly `?sheets=` (the stacked-sheet state), but also any
 * param another hook on the page manages — is carried over untouched. Rebuilding the query from
 * scratch would silently close every open sheet on the first filter toggle.
 *
 * Owned keys are rewritten: the TableView grammar via {@link serializeTableViewQuery}, extras as plain
 * `?key=value` entries with empty / default values stripped. Returns the encoded string without `?`.
 */
export function mergeTableViewSearch(
    current: URLSearchParams | { toString(): string },
    nextQuery: TableViewQuery,
    nextExtras: Record<string, unknown>,
    extras: Record<string, TableViewExtraSerializer> | undefined,
): string {
    const owned = new Set<string>([...TABLE_VIEW_WIRE_KEYS, ...Object.keys(extras ?? {})]);
    const params = new URLSearchParams();
    for (const [key, value] of new URLSearchParams(current.toString())) {
        if (!owned.has(key)) params.append(key, value);
    }
    for (const [key, value] of serializeTableViewQuery(nextQuery)) params.append(key, value);
    if (extras !== undefined) {
        for (const [key, parser] of Object.entries(extras)) {
            const value = nextExtras[key];
            if (value === null || value === undefined || value === parser.defaultValue) continue;
            const serialized = parser.serialize(value as never);
            if (serialized === "" || serialized === null) continue;
            params.set(key, serialized);
        }
    }
    return params.toString();
}
