import { describe, expect, it } from "vitest";

import { ToolError } from "../api/errors";

import { canonicalJson, encodeCursor, nextCursor, readCursor } from "./pagination";

const FILTERS = { status: ["publish"], query: "کیف" };

describe("cursors", () => {
    it("starts at page 1 with the default or the clamped limit", () => {
        expect(readCursor(undefined, undefined, FILTERS)).toEqual({ page: 1, limit: 20 });
        expect(readCursor(undefined, 500, FILTERS)).toEqual({ page: 1, limit: 100 });
        expect(readCursor(undefined, 80, FILTERS, 50)).toEqual({ page: 1, limit: 50 });
    });

    it("round-trips page and limit for the same filters in any key order", () => {
        const cursor = nextCursor(1, 25, 3, FILTERS)!;
        expect(readCursor(cursor, undefined, { query: "کیف", status: ["publish"] })).toEqual({ page: 2, limit: 25 });
    });

    it("keeps the cursor's page size over a new limit", () => {
        expect(readCursor(encodeCursor(3, 10, FILTERS), 50, FILTERS)).toEqual({ page: 3, limit: 10 });
    });

    it("answers no cursor on the last page", () => {
        expect(nextCursor(3, 20, 3, FILTERS)).toBeNull();
    });

    it.each([
        ["other filters", encodeCursor(2, 20, { status: ["draft"] })],
        ["garbage", "not-a-cursor"],
        ["a page size over the cap", encodeCursor(2, 500, FILTERS)],
    ])("refuses a cursor for %s with CURSOR_MISMATCH", (_label, cursor) => {
        try {
            readCursor(cursor, undefined, FILTERS);
            expect.unreachable();
        } catch (error) {
            expect(error).toBeInstanceOf(ToolError);
            expect((error as ToolError).payload.code).toBe("CURSOR_MISMATCH");
        }
    });

    it("drops undefined keys from the canonical form", () => {
        expect(canonicalJson({ b: 1, a: undefined, c: [1, { z: 1, y: 2 }] })).toBe('{"b":1,"c":[1,{"y":2,"z":1}]}');
    });
});
