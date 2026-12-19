import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { activeHeadingId, isAtBottom } from "./toc-spy";

const headings = (...tops: number[]) => tops.map((top, index) => ({ id: `h-${index}`, top }));

describe("activeHeadingId", () => {
    test("marks nothing while the reader is above the first heading", () => {
        assert.equal(activeHeadingId(headings(400, 900, 1600), 160, false), null);
        assert.equal(activeHeadingId(headings(161), 160, false), null);
    });

    test("marks the last heading that has reached the reading line", () => {
        assert.equal(activeHeadingId(headings(160, 900), 160, false), "h-0");
        assert.equal(activeHeadingId(headings(-800, -20, 300), 160, false), "h-1");
        assert.equal(activeHeadingId(headings(-2000, -900, -10), 160, false), "h-2");
    });

    test("marks the last heading at the bottom of the page, even before it reaches the line", () => {
        assert.equal(activeHeadingId(headings(-900, 120, 500), 160, true), "h-2");
    });

    test("an empty outline marks nothing", () => {
        assert.equal(activeHeadingId([], 160, true), null);
    });
});

describe("isAtBottom", () => {
    test("is true within the slack at the end of a scrolled page only", () => {
        assert.equal(isAtBottom(1000, 800, 1800), true);
        assert.equal(isAtBottom(997, 800, 1800), true);
        assert.equal(isAtBottom(990, 800, 1800), false);
        assert.equal(isAtBottom(0, 900, 800), false);
    });
});
