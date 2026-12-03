import { describe, expect, it } from "vitest";

import { capProgress, daysSinceEnd, priceFromPercent } from "./deal-form";

describe("priceFromPercent", () => {
    it("takes the percent off the regular price, rounded to a whole toman", () => {
        expect(priceFromPercent(12_000_000, 20)).toBe(9_600_000);
        expect(priceFromPercent(99_990, 15)).toBe(84_990);
    });

    it("refuses a missing regular price or a percent outside (0, 100)", () => {
        expect(priceFromPercent(null, 20)).toBeNull();
        expect(priceFromPercent(1000, null)).toBeNull();
        expect(priceFromPercent(1000, 0)).toBeNull();
        expect(priceFromPercent(1000, 100)).toBeNull();
    });
});

describe("daysSinceEnd", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");
    it("is null while the deal runs and at least one day once it ended", () => {
        expect(daysSinceEnd("2026-12-04T00:00:00Z", now)).toBeNull();
        expect(daysSinceEnd("2026-12-03T11:00:00Z", now)).toBe(1);
        expect(daysSinceEnd("2026-11-30T11:00:00Z", now)).toBe(3);
    });
});

describe("capProgress", () => {
    it("is the sold share of the cap, capped at 100, and null without a cap", () => {
        expect(capProgress(5, 20)).toBe(25);
        expect(capProgress(30, 20)).toBe(100);
        expect(capProgress(3, null)).toBeNull();
    });
});
