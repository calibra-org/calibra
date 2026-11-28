import { describe, expect, it } from "vitest";

import { bodyRowPropsEqual, keepInRange } from "./row-window";

describe("bodyRowPropsEqual", () => {
    const row = { id: "a" };
    const render = () => null;
    const base: {
        row: { id: string };
        isSelected: boolean;
        isExpanded: boolean;
        cellClass: string;
        renderSubComponent?: () => null;
    } = { row, isSelected: false, isExpanded: false, cellClass: "p-2", renderSubComponent: render };

    it("treats identical props as equal", () => {
        expect(bodyRowPropsEqual(base, { ...base })).toBe(true);
    });

    it.each([
        ["selection", { isSelected: true }],
        ["expansion", { isExpanded: true }],
        ["density class", { cellClass: "p-1" }],
        ["row object", { row: { id: "a" } }],
    ])("re-renders when the %s changes", (_label, patch) => {
        expect(bodyRowPropsEqual(base, { ...base, ...patch })).toBe(false);
    });

    it("ignores a new inline sub-row renderer on a closed row", () => {
        expect(bodyRowPropsEqual(base, { ...base, renderSubComponent: () => null })).toBe(true);
    });

    it("re-renders the open row when its sub-row renderer changes", () => {
        const open = { ...base, isExpanded: true };
        expect(bodyRowPropsEqual(open, { ...open, renderSubComponent: () => null })).toBe(false);
        expect(bodyRowPropsEqual(open, { ...open })).toBe(true);
    });

    it("re-renders when the sub-row renderer appears or goes away", () => {
        expect(bodyRowPropsEqual(base, { ...base, renderSubComponent: undefined })).toBe(false);
    });

    it("re-renders when a prop is added or dropped", () => {
        expect(bodyRowPropsEqual(base, { ...base, extra: 1 } as typeof base)).toBe(false);
    });
});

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
