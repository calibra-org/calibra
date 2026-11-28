import { describe, expect, it } from "vitest";

import { singleSortToTableView, tableViewToSingleSort } from "./facet-adapter";
import type { TableViewSort } from "./types";

describe("tableViewToSingleSort", () => {
    it("returns undefined without a sort", () => {
        expect(tableViewToSingleSort([])).toBeUndefined();
    });

    it("projects the first entry", () => {
        expect(
            tableViewToSingleSort([
                { field: "name", dir: "desc" },
                { field: "sku", dir: "asc" },
            ]),
        ).toEqual({ id: "name", direction: "desc" });
    });

    /** Column memos depend on the result, so the same source array must yield the same object. */
    it("returns the same object for the same source array", () => {
        const sort: TableViewSort[] = [{ field: "price", dir: "asc" }];
        expect(tableViewToSingleSort(sort)).toBe(tableViewToSingleSort(sort));
    });

    it("returns a new object for a different array", () => {
        const a = tableViewToSingleSort([{ field: "price", dir: "asc" }]);
        const b = tableViewToSingleSort([{ field: "price", dir: "asc" }]);
        expect(a).toEqual(b);
        expect(a).not.toBe(b);
    });

    it("does not serve a stale projection after the array is mutated", () => {
        const sort: TableViewSort[] = [{ field: "price", dir: "asc" }];
        tableViewToSingleSort(sort);
        sort[0] = { field: "price", dir: "desc" };
        expect(tableViewToSingleSort(sort)).toEqual({ id: "price", direction: "desc" });
    });

    it("round-trips through singleSortToTableView", () => {
        expect(singleSortToTableView(tableViewToSingleSort([{ field: "name", dir: "asc" }]))).toEqual([
            { field: "name", dir: "asc" },
        ]);
    });
});
