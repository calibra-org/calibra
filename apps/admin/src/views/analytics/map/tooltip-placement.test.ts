import { describe, expect, it } from "vitest";

import { placeTooltip } from "./tooltip-placement";

const viewport = { width: 1000, height: 800 };
const size = { width: 200, height: 100 };

describe("placeTooltip", () => {
    it("sits below and after the pointer when there is room", () => {
        expect(placeTooltip({ x: 100, y: 100 }, size, viewport)).toEqual({ x: 114, y: 114 });
    });

    it("flips to the left of the pointer near the right edge", () => {
        expect(placeTooltip({ x: 900, y: 100 }, size, viewport)).toEqual({ x: 686, y: 114 });
    });

    it("flips above the pointer near the bottom edge", () => {
        expect(placeTooltip({ x: 100, y: 750 }, size, viewport)).toEqual({ x: 114, y: 636 });
    });

    it("keeps the tooltip on screen when neither side fits", () => {
        const wide = { width: 900, height: 100 };
        expect(placeTooltip({ x: 500, y: 100 }, wide, viewport).x).toBe(8);
    });

    it("stays exactly at the edge margin at the boundary", () => {
        /** 778 + 14 + 200 = 992 = viewport - margin: fits without flipping. */
        expect(placeTooltip({ x: 778, y: 0 }, size, viewport).x).toBe(792);
        expect(placeTooltip({ x: 779, y: 0 }, size, viewport).x).toBe(565);
    });
});
