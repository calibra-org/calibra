import { describe, expect, it } from "vitest";

import { deviceShareSeries, displayPath, isDeviceKey, percentDelta, roundedShares } from "./audience-lib";

describe("roundedShares", () => {
    it("always adds up to exactly 100", () => {
        expect(roundedShares([805, 152, 43])).toEqual([81, 15, 4]);
        expect(roundedShares([1, 1, 1])).toEqual([34, 33, 33]);
        expect(roundedShares([2, 0, 0])).toEqual([100, 0, 0]);
        const sum = roundedShares([7113, 1087, 326]).reduce((a, b) => a + b, 0);
        expect(sum).toBe(100);
    });

    it("is all zeros for an empty whole", () => {
        expect(roundedShares([0, 0, 0])).toEqual([0, 0, 0]);
    });
});

describe("deviceShareSeries", () => {
    it("turns visits per device into per-period shares, and empty periods into zeros", () => {
        expect(
            deviceShareSeries([
                { date: "2026-11-01", mobile: 8, desktop: 1, tablet: 1, sessions: 10 },
                { date: "2026-11-02", mobile: 0, desktop: 0, tablet: 0, sessions: 0 },
            ]),
        ).toEqual([
            { date: "2026-11-01", sessions: 10, mobile: 0.8, desktop: 0.1, tablet: 0.1 },
            { date: "2026-11-02", sessions: 0, mobile: 0, desktop: 0, tablet: 0 },
        ]);
    });
});

describe("small helpers", () => {
    it("names the home page and passes other paths through", () => {
        expect(displayPath("/", "Home")).toBe("Home");
        expect(displayPath("/product/گوشی", "Home")).toBe("/product/گوشی");
    });

    it("guards device keys", () => {
        expect(isDeviceKey("mobile")).toBe(true);
        expect(isDeviceKey("phone")).toBe(false);
    });

    it("computes KPI deltas only with a comparison", () => {
        expect(percentDelta(120, 100)).toBe(20);
        expect(percentDelta(5, 0)).toBe(100);
        expect(percentDelta(0, 0)).toBe(0);
        expect(percentDelta(5, undefined)).toBeUndefined();
    });
});
