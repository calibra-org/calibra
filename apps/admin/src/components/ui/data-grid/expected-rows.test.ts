import { describe, expect, it } from "vitest";

import { expectedRowsKey, parseExpectedRows, rememberRows } from "./expected-rows";

describe("a table's remembered size", () => {
    it("is kept per shop, view and table", () => {
        expect(expectedRowsKey("/volta/orders", "", "a")).not.toBe(expectedRowsKey("/mehr/orders", "", "a"));
        expect(expectedRowsKey("/volta/orders", "tab=paid", "a")).not.toBe(expectedRowsKey("/volta/orders", "", "a"));
        expect(expectedRowsKey("/volta/orders", "b=2&a=1", "a")).toBe(expectedRowsKey("/volta/orders", "a=1&b=2", "a"));
        expect(expectedRowsKey("/volta/orders", "sheets=order~12", "a")).toBe(expectedRowsKey("/volta/orders", "", "a"));
    });

    it("survives a broken or foreign store", () => {
        expect(parseExpectedRows(null)).toEqual({});
        expect(parseExpectedRows("{nope")).toEqual({});
        expect(parseExpectedRows("[1]")).toEqual({});
        expect(parseExpectedRows('{"a":{"rows":3,"total":40},"b":{"rows":-1,"total":2},"c":null}')).toEqual({
            a: { rows: 3, total: 40 },
        });
    });

    it("forgets the oldest table first", () => {
        let all = {};
        for (let i = 0; i < 205; i += 1) all = rememberRows(all, `t${i}`, { rows: 1, total: 1 });
        all = rememberRows(all, "t5", { rows: 2, total: 2 });
        expect(Object.keys(all)).toHaveLength(200);
        expect(Object.keys(all).at(-1)).toBe("t5");
        expect(all).not.toHaveProperty("t0");
    });
});
