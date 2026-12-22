import { describe, expect, it } from "vitest";

import { canvasDensity, PDF_MAX_SCALE, PDF_MIN_SCALE, scaleOf, stepScale, toggleScale } from "./pdf-zoom";

const A4 = { width: 794, height: 1123 };

describe("pdf zoom", () => {
    it("fits the width, or the whole page", () => {
        expect(scaleOf("width", A4, { width: 794 + 32, height: 500 })).toBe(1);
        expect(scaleOf("page", A4, { width: 2000, height: 1123 / 2 + 32 })).toBeCloseTo(0.5);
        expect(scaleOf("page", A4, { width: 397 + 32, height: 5000 })).toBeCloseTo(0.5);
    });

    it("never leaves the range, and waits for a measured pane", () => {
        expect(scaleOf(99, A4, A4)).toBe(PDF_MAX_SCALE);
        expect(scaleOf("width", A4, { width: 60, height: 60 })).toBe(PDF_MIN_SCALE);
        expect(scaleOf("width", A4, { width: 0, height: 0 })).toBe(1);
    });

    it("steps to the next stop, skipping one it is already at", () => {
        expect(stepScale(0.93, 1)).toBe(1);
        expect(stepScale(0.99, 1)).toBe(1.25);
        expect(stepScale(0.93, -1)).toBe(0.75);
        expect(stepScale(PDF_MAX_SCALE, 1)).toBe(PDF_MAX_SCALE);
        expect(stepScale(PDF_MIN_SCALE, -1)).toBe(PDF_MIN_SCALE);
    });

    it("double-click goes close and comes back", () => {
        expect(toggleScale("width", 1)).toBe(2);
        expect(toggleScale("page", 0.5)).toBe(1.5);
        expect(toggleScale(2, 2)).toBe("width");
    });

    it("draws at the screen's density until the canvas would get too big", () => {
        expect(canvasDensity({ width: 1000, height: 1000 }, 2, 16e6)).toBe(2);
        expect(canvasDensity({ width: 4000, height: 4000 }, 2, 16e6)).toBe(1);
    });
});
