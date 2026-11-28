import { describe, expect, it } from "vitest";

import { keepInRange } from "./row-window";

describe("keepInRange", () => {
    it("adds a focused row outside the window, keeping the indexes sorted", () => {
        expect(keepInRange([10, 11, 12], 2, 100)).toEqual([2, 10, 11, 12]);
        expect(keepInRange([10, 11, 12], 80, 100)).toEqual([10, 11, 12, 80]);
    });

    it("returns the same list when the row is already rendered", () => {
        const indexes = [3, 4, 5];
        expect(keepInRange(indexes, 4, 100)).toBe(indexes);
    });

    it.each([-1, 100, 1.5, Number.NaN])("ignores %s (not a row of a 100-row page)", (keep) => {
        expect(keepInRange([0, 1], keep, 100)).toEqual([0, 1]);
    });
});
