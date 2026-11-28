import { parseAsBoolean, parseAsString } from "nuqs";
import { describe, expect, test } from "vitest";

import { mergeTableViewSearch } from "./merge-search";
import { EMPTY_TABLE_VIEW_QUERY } from "./serialize";
import type { TableViewQuery } from "./types";

const extras = {
    q: parseAsString.withDefault(""),
    trashed: parseAsBoolean.withDefault(false),
};

const paidFilter: TableViewQuery = {
    ...EMPTY_TABLE_VIEW_QUERY,
    filter: [{ field: "status", op: "eq", value: "paid" }],
};

function merge(current: string, query: TableViewQuery, values: Record<string, unknown> = {}): URLSearchParams {
    return new URLSearchParams(mergeTableViewSearch(new URLSearchParams(current), query, values, extras));
}

describe("mergeTableViewSearch", () => {
    test("keeps the sheet stack param when a filter changes", () => {
        const next = merge("sheets=orders.preview~42", paidFilter);
        expect(next.get("sheets")).toBe("orders.preview~42");
        expect(next.getAll("filter[]")).toEqual(["status:eq:paid"]);
    });

    test("keeps every unrelated key, including repeated ones", () => {
        const next = merge("foo=1&foo=2&bar=x", EMPTY_TABLE_VIEW_QUERY);
        expect(next.getAll("foo")).toEqual(["1", "2"]);
        expect(next.get("bar")).toBe("x");
    });

    test("rewrites owned TableView keys instead of appending to them", () => {
        const next = merge("filter[]=status:eq:draft&sort[]=total:asc&page=4", paidFilter);
        expect(next.getAll("filter[]")).toEqual(["status:eq:paid"]);
        expect(next.getAll("sort[]")).toEqual([]);
        expect(next.get("page")).toBeNull();
    });

    test("drops an owned extra that returns to its default", () => {
        const next = merge("q=shoes&trashed=true&sheets=a~1", EMPTY_TABLE_VIEW_QUERY, { q: "", trashed: false });
        expect(next.get("q")).toBeNull();
        expect(next.get("trashed")).toBeNull();
        expect(next.get("sheets")).toBe("a~1");
    });

    test("writes non-default extras", () => {
        const next = merge("", EMPTY_TABLE_VIEW_QUERY, { q: "shoes", trashed: true });
        expect(next.get("q")).toBe("shoes");
        expect(next.get("trashed")).toBe("true");
    });

    test("returns an empty string when nothing remains", () => {
        expect(mergeTableViewSearch(new URLSearchParams("page=2"), EMPTY_TABLE_VIEW_QUERY, {}, undefined)).toBe("");
    });
});
