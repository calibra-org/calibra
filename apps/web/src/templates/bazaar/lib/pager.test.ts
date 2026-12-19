import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { pagerItems } from "./pager";

const pages = (page: number, last: number) =>
    pagerItems(page, last)
        .map((item) => (item.kind === "page" ? String(item.page) : "…"))
        .join(" ");

describe("pagerItems", () => {
    test("a single page has no pager", () => {
        assert.deepEqual(pagerItems(1, 1), []);
    });
    test("short runs list every page", () => {
        assert.equal(pages(1, 2), "1 2");
        assert.equal(pages(2, 4), "1 2 3 4");
        assert.equal(pages(1, 4), "1 2 3 4");
    });
    test("long runs keep the ends and the neighbours with gaps", () => {
        assert.equal(pages(1, 10), "1 2 … 10");
        assert.equal(pages(5, 10), "1 … 4 5 6 … 10");
        assert.equal(pages(10, 10), "1 … 9 10");
    });
    test("a gap never hides one page", () => {
        assert.equal(pages(4, 10), "1 2 3 4 5 … 10");
        assert.equal(pages(1, 3), "1 2 3");
    });
    test("an out-of-range page is clamped", () => {
        assert.equal(pages(99, 3), "1 2 3");
    });
});
