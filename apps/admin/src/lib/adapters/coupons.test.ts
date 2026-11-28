import { describe, expect, it } from "vitest";

import { isCouponId } from "./coupons";

describe("isCouponId", () => {
    it.each([1, 42, Number.MAX_SAFE_INTEGER])("accepts %d", (id) => {
        expect(isCouponId(id)).toBe(true);
    });

    it.each([
        ["null (create flow)", null],
        ["0 (create-flow placeholder)", 0],
        ["negative", -3],
        ["fractional", 1.5],
        ["NaN from /coupons/abc", Number("abc")],
        ["Infinity", Number.POSITIVE_INFINITY],
        ["unsafe integer", Number.MAX_SAFE_INTEGER + 1],
    ])("rejects %s", (_label, id) => {
        expect(isCouponId(id)).toBe(false);
    });
});
