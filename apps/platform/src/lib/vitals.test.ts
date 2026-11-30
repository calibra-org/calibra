import { describe, expect, it } from "vitest";

import { levelOfRating, ratingSplit, vitalBand, vitalChangePct } from "./vitals";

describe("vitals helpers", () => {
    it("maps ratings onto console levels", () => {
        expect(levelOfRating("good")).toBe("ok");
        expect(levelOfRating("ni")).toBe("warning");
        expect(levelOfRating("poor")).toBe("critical");
        expect(levelOfRating(null)).toBe("unknown");
    });

    it("turns thresholds into a chart band", () => {
        expect(vitalBand({ metric: "LCP", good: 2500, poor: 4000, unit: "ms" })).toEqual({
            key: "vitals.LCP",
            direction: "above",
            warning: 2500,
            critical: 4000,
        });
        expect(vitalBand(undefined)).toBeUndefined();
    });

    it("computes a lower-is-better change", () => {
        expect(vitalChangePct(2200, 2000)).toBe(10);
        expect(vitalChangePct(1500, 2000)).toBe(-25);
        expect(vitalChangePct(1500, null)).toBeNull();
        expect(vitalChangePct(null, 2000)).toBeNull();
    });

    it("splits a cell's measurements by rating", () => {
        expect(ratingSplit({ samples: 4, good: 2, ni: 1, poor: 1 })).toEqual({ good: 0.5, ni: 0.25, poor: 0.25 });
        expect(ratingSplit({ samples: 0, good: 0, ni: 0, poor: 0 })).toEqual({ good: 0, ni: 0, poor: 0 });
    });
});
