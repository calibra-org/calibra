import { describe, expect, it } from "vitest";

import {
    type ColumnSlot,
    reorderMovable,
    resolveDropIndex,
    resolveFlipDeltas,
    resolveIndicatorX,
    resolveKeyboardMove,
    resolveShift,
} from "./column-motion";

/** Three columns laid out left → right: a[0,100) b[100,250) c[250,300). */
const LTR: ColumnSlot[] = [
    { id: "a", left: 0, width: 100 },
    { id: "b", left: 100, width: 150 },
    { id: "c", left: 250, width: 50 },
];

/** The same reading order under RTL: a sits physically rightmost. */
const RTL: ColumnSlot[] = [
    { id: "a", left: 200, width: 100 },
    { id: "b", left: 50, width: 150 },
    { id: "c", left: 0, width: 50 },
];

describe("resolveDropIndex", () => {
    it.each([
        { dx: 0, expected: 0 },
        { dx: 124, expected: 0 },
        { dx: 126, expected: 1 },
        { dx: 224, expected: 1 },
        { dx: 226, expected: 2 },
        { dx: -500, expected: 0 },
        { dx: 5000, expected: 2 },
    ])("LTR: dragging the first column by $dx lands at $expected", ({ dx, expected }) => {
        expect(resolveDropIndex(LTR, 0, dx, false)).toBe(expected);
    });

    it.each([
        { dx: 0, expected: 0 },
        { dx: -124, expected: 0 },
        { dx: -126, expected: 1 },
        { dx: -226, expected: 2 },
        { dx: 300, expected: 0 },
    ])("RTL: dragging the first column by $dx (leftward = forward) lands at $expected", ({ dx, expected }) => {
        expect(resolveDropIndex(RTL, 0, dx, true)).toBe(expected);
    });

    it("moves the last column to the front once it crosses every centre", () => {
        expect(resolveDropIndex(LTR, 2, -226, false)).toBe(0);
        expect(resolveDropIndex(LTR, 2, -100, false)).toBe(1);
    });

    it("returns the origin for an unknown index", () => {
        expect(resolveDropIndex(LTR, 7, 100, false)).toBe(7);
    });
});

describe("resolveShift", () => {
    it.each([
        { index: 0, from: 1, to: 2, rtl: false, expected: 0 },
        { index: 2, from: 1, to: 2, rtl: false, expected: -40 },
        { index: 2, from: 1, to: 2, rtl: true, expected: 40 },
        { index: 0, from: 2, to: 0, rtl: false, expected: 40 },
        { index: 1, from: 2, to: 0, rtl: false, expected: 40 },
        { index: 1, from: 2, to: 0, rtl: true, expected: -40 },
        { index: 3, from: 2, to: 0, rtl: false, expected: 0 },
        { index: 1, from: 1, to: 1, rtl: false, expected: 0 },
    ])("index $index, $from→$to (rtl=$rtl) shifts $expected", ({ index, from, to, rtl, expected }) => {
        expect(resolveShift(index, from, to, 40, rtl)).toBe(expected);
    });
});

describe("resolveIndicatorX", () => {
    it("LTR: the line sits after the widths of the columns that end up before the dragged one", () => {
        expect(resolveIndicatorX(LTR, 0, 0, false)).toBe(0);
        expect(resolveIndicatorX(LTR, 0, 1, false)).toBe(150);
        expect(resolveIndicatorX(LTR, 0, 2, false)).toBe(200);
        expect(resolveIndicatorX(LTR, 2, 0, false)).toBe(0);
        expect(resolveIndicatorX(LTR, 2, 1, false)).toBe(100);
    });

    it("RTL: measures from the physical right edge", () => {
        expect(resolveIndicatorX(RTL, 0, 0, true)).toBe(300);
        expect(resolveIndicatorX(RTL, 0, 1, true)).toBe(150);
        expect(resolveIndicatorX(RTL, 0, 2, true)).toBe(100);
    });

    it("is 0 for an empty set", () => {
        expect(resolveIndicatorX([], 0, 0, false)).toBe(0);
    });
});

describe("reorderMovable", () => {
    const order = ["select", "a", "hidden", "b", "c", "actions"];
    const movable = ["a", "b", "c"];

    it("moves within the movable set and keeps pinned / hidden ids in their slots", () => {
        expect(reorderMovable(order, movable, "a", 2)).toEqual(["select", "b", "hidden", "c", "a", "actions"]);
        expect(reorderMovable(order, movable, "c", 0)).toEqual(["select", "c", "hidden", "a", "b", "actions"]);
    });

    it("clamps an out-of-range target", () => {
        expect(reorderMovable(order, movable, "a", 99)).toEqual(["select", "b", "hidden", "c", "a", "actions"]);
        expect(reorderMovable(order, movable, "c", -4)).toEqual(["select", "c", "hidden", "a", "b", "actions"]);
    });

    it("returns an equal copy for a no-op or an id that cannot move", () => {
        const same = reorderMovable(order, movable, "b", 1);
        expect(same).toEqual(order);
        expect(same).not.toBe(order);
        expect(reorderMovable(order, movable, "actions", 0)).toEqual(order);
    });
});

describe("resolveKeyboardMove", () => {
    it.each([
        { index: 1, key: "ArrowLeft", rtl: false, expected: 0 },
        { index: 1, key: "ArrowRight", rtl: false, expected: 2 },
        { index: 1, key: "ArrowLeft", rtl: true, expected: 2 },
        { index: 1, key: "ArrowRight", rtl: true, expected: 0 },
        { index: 2, key: "Home", rtl: false, expected: 0 },
        { index: 0, key: "End", rtl: true, expected: 3 },
    ])("$key from $index (rtl=$rtl) → $expected", ({ index, key, rtl, expected }) => {
        expect(resolveKeyboardMove(index, 4, key, rtl)).toBe(expected);
    });

    it.each([
        { index: 0, key: "ArrowLeft", rtl: false },
        { index: 3, key: "ArrowRight", rtl: false },
        { index: 0, key: "ArrowRight", rtl: true },
        { index: 0, key: "Home", rtl: false },
        { index: 3, key: "End", rtl: false },
        { index: 1, key: "ArrowUp", rtl: false },
        { index: -1, key: "Home", rtl: false },
    ])("$key from $index (rtl=$rtl) does not move", ({ index, key, rtl }) => {
        expect(resolveKeyboardMove(index, 4, key, rtl)).toBeNull();
    });

    it("never moves a lone column", () => {
        expect(resolveKeyboardMove(0, 1, "End", false)).toBeNull();
    });
});

describe("resolveFlipDeltas", () => {
    it("inverts each moved column and skips the still and the new ones", () => {
        const before = new Map([
            ["a", 0],
            ["b", 100],
            ["c", 250.4],
        ]);
        const after = new Map([
            ["a", 150],
            ["b", 0],
            ["c", 250],
            ["d", 400],
        ]);
        expect([...resolveFlipDeltas(before, after)]).toEqual([
            ["a", -150],
            ["b", 100],
        ]);
    });
});
