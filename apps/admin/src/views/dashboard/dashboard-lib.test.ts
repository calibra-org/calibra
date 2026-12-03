import { describe, expect, it } from "vitest";

import {
    donutSlices,
    initialOf,
    isDashboardRange,
    niceScale,
    relativeShopDay,
    scaleMoney,
    shopDay,
    sparklinePoints,
} from "./dashboard-lib";

describe("scaleMoney", () => {
    it("scales a toman amount to millions with one decimal", () => {
        /** 184,000,000 rial = 18,400,000 toman. */
        expect(scaleMoney(184_000_000, 10, "en")).toEqual({ amount: "18.4", scale: "million" });
        expect(scaleMoney(184_000_000, 10, "fa")).toEqual({ amount: "۱۸٫۴", scale: "million" });
    });

    it("drops the decimal from three-digit figures and steps up to billions", () => {
        expect(scaleMoney(2_928_000_000, 10, "en")).toEqual({ amount: "293", scale: "million" });
        expect(scaleMoney(25_000_000_000, 10, "en")).toEqual({ amount: "2.5", scale: "billion" });
    });

    it("leaves small amounts unscaled", () => {
        expect(scaleMoney(0, 10, "fa")).toEqual({ amount: "۰", scale: null });
        expect(scaleMoney(9_990, 10, "en")).toEqual({ amount: "999", scale: null });
        expect(scaleMoney(12_000, 10, "en")).toEqual({ amount: "1.2", scale: "thousand" });
    });
});

describe("donutSlices", () => {
    it("keeps up to five slices, largest first, with their share and status colour", () => {
        const slices = donutSlices([
            { status: "processing", count: 30 },
            { status: "completed", count: 70 },
        ]);
        expect(slices.map((s) => [s.key, s.count, s.share])).toEqual([
            ["completed", 70, 0.7],
            ["processing", 30, 0.3],
        ]);
        expect(slices[0]?.color).toBe("hsl(var(--chart-status-completed))");
    });

    it("folds everything past the fourth slice into «سایر» when there are more than five", () => {
        const slices = donutSlices([
            { status: "completed", count: 40 },
            { status: "processing", count: 20 },
            { status: "pending", count: 15 },
            { status: "on_hold", count: 10 },
            { status: "cancelled", count: 8 },
            { status: "refunded", count: 7 },
        ]);
        expect(slices.map((s) => s.key)).toEqual(["completed", "processing", "pending", "on_hold", "other"]);
        expect(slices.at(-1)?.count).toBe(15);
        expect(slices.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1);
    });

    it("returns nothing for an empty window", () => {
        expect(donutSlices([])).toEqual([]);
        expect(donutSlices([{ status: "completed", count: 0 }])).toEqual([]);
    });
});

describe("shop days", () => {
    it("buckets an instant by its Tehran calendar day, not UTC", () => {
        /** 21:00 UTC is 00:30 the next day in Tehran (UTC+03:30). */
        expect(shopDay(new Date("2026-12-01T21:00:00Z"))).toBe("2026-12-02");
        expect(shopDay(new Date("2026-12-01T20:00:00Z"))).toBe("2026-12-01");
    });

    it("names today and yesterday in shop days", () => {
        const now = new Date("2026-12-02T08:00:00Z");
        expect(relativeShopDay(new Date("2026-12-01T21:00:00Z"), now)).toBe("today");
        expect(relativeShopDay(new Date("2026-12-01T20:00:00Z"), now)).toBe("yesterday");
        expect(relativeShopDay(new Date("2026-11-29T08:00:00Z"), now)).toBe("earlier");
    });
});

describe("niceScale", () => {
    it("rounds the axis to a friendly step", () => {
        expect(niceScale(26_400_000, 3)).toEqual({ max: 30_000_000, step: 10_000_000 });
        expect(niceScale(7, 4)).toEqual({ max: 8, step: 2 });
        expect(niceScale(0)).toEqual({ max: 1, step: 1 });
    });
});

describe("sparklinePoints", () => {
    it("spans the box with the highest value at the top", () => {
        const points = sparklinePoints([0, 10], 72, 24, 2);
        expect(points).toEqual([
            [2, 22],
            [70, 2],
        ]);
    });

    it("draws a flat series through the middle", () => {
        expect(sparklinePoints([3, 3, 3], 72, 24).map(([, y]) => y)).toEqual([12, 12, 12]);
    });
});

describe("small helpers", () => {
    it("picks the first letter of a name for the avatar", () => {
        expect(initialOf("  مریم رضایی")).toBe("م");
        expect(initialOf("ali")).toBe("A");
        expect(initialOf("")).toBe("?");
    });

    it("accepts only the four dashboard windows", () => {
        expect(isDashboardRange("14")).toBe(true);
        expect(isDashboardRange(90)).toBe(true);
        expect(isDashboardRange(5)).toBe(false);
    });
});
