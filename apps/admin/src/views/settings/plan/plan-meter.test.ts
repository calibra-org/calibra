import { describe, expect, it } from "vitest";

import { formatStorage, meterLevel } from "./plan-meter";

describe("plan meters", () => {
    it.each([
        [0, null, "ok"],
        [9_999, null, "ok"],
        [399, 500, "ok"],
        [400, 500, "near"],
        [500, 500, "full"],
        [501, 500, "full"],
        [0, 0, "full"],
    ] as const)("%s of %s is %s", (used, limit, level) => {
        expect(meterLevel({ used, limit })).toBe(level);
    });

    it.each([
        [0, "0 KB"],
        [1_500, "1.5 KB"],
        [48_200_000, "48 MB"],
        [1_000_000_000, "1 GB"],
        [200_000_000_000, "200 GB"],
    ])("%s bytes reads %s", (bytes, text) => {
        expect(formatStorage(bytes, String)).toBe(`\u2066${text}\u2069`);
    });
});
