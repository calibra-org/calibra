import { describe, expect, it } from "vitest";

import { axisDisplay, rateAgainst, ratingShares, trendCeiling, vitalChange, vitalDisplay } from "./vitals-lib";

describe("vitalDisplay", () => {
    it("prints seconds from one second up and milliseconds below", () => {
        expect(vitalDisplay("LCP", 2456)).toEqual({ unit: "s", value: 2.46 });
        expect(vitalDisplay("LCP", 1000)).toEqual({ unit: "s", value: 1 });
        expect(vitalDisplay("INP", 184.4)).toEqual({ unit: "ms", value: 184 });
        expect(vitalDisplay("TTFB", 999)).toEqual({ unit: "ms", value: 999 });
    });

    it("prints CLS as a two-decimal score", () => {
        expect(vitalDisplay("CLS", 0.1234)).toEqual({ unit: "score", value: 0.12 });
    });
});

describe("ratingShares", () => {
    it("adds up to exactly 100", () => {
        expect(ratingShares({ good: 1, ni: 1, poor: 1 })).toEqual({ good: 34, ni: 33, poor: 33 });
        expect(ratingShares({ good: 805, ni: 152, poor: 43 })).toEqual({ good: 81, ni: 15, poor: 4 });
    });

    it("is all zeros without samples", () => {
        expect(ratingShares({ good: 0, ni: 0, poor: 0 })).toEqual({ good: 0, ni: 0, poor: 0 });
    });
});

describe("vitalChange", () => {
    it("treats lower as better", () => {
        expect(vitalChange(2000, 2500)).toEqual({ percent: -20, better: true });
        expect(vitalChange(330, 300)).toEqual({ percent: 10, better: false });
    });

    it("is undefined without a baseline", () => {
        expect(vitalChange(2000, null)).toBeUndefined();
        expect(vitalChange(null, 2000)).toBeUndefined();
        expect(vitalChange(0.1, 0)).toBeUndefined();
    });
});

describe("trendCeiling", () => {
    it("always shows the poor line, and the highest point when above it", () => {
        expect(trendCeiling([1000, null, 1500], 4000)).toBeCloseTo(4600);
        expect(trendCeiling([9000], 4000)).toBeCloseTo(9900);
        expect(trendCeiling([], 0.25)).toBeCloseTo(0.2875);
    });
});

describe("rateAgainst", () => {
    it("includes the good bound and excludes the poor bound", () => {
        const lcp = { good: 2500, poor: 4000 };
        expect(rateAgainst(2500, lcp)).toBe("good");
        expect(rateAgainst(2501, lcp)).toBe("ni");
        expect(rateAgainst(4000, lcp)).toBe("ni");
        expect(rateAgainst(4001, lcp)).toBe("poor");
    });
});

describe("axisDisplay", () => {
    it("keeps one unit across the axis", () => {
        expect(axisDisplay("LCP", 0, 4600)).toEqual({ unit: "s", value: 0 });
        expect(axisDisplay("LCP", 1500, 4600)).toEqual({ unit: "s", value: 1.5 });
        expect(axisDisplay("INP", 250, 575)).toEqual({ unit: "ms", value: 250 });
        expect(axisDisplay("CLS", 0.1, 0.3)).toEqual({ unit: "score", value: 0.1 });
    });
});
