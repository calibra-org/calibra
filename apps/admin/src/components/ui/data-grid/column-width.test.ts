import { describe, expect, it } from "vitest";

import { clampWidth, RESIZE_STEP, RESIZE_STEP_LARGE, resolveKeyboardResize } from "./column-width";

const BOUNDS = { min: 80, max: 640 };

describe("clampWidth", () => {
    it.each([
        { width: 50, expected: 80 },
        { width: 80, expected: 80 },
        { width: 200.4, expected: 200 },
        { width: 640, expected: 640 },
        { width: 9000, expected: 640 },
    ])("$width → $expected", ({ width, expected }) => {
        expect(clampWidth(width, BOUNDS)).toBe(expected);
    });
});

describe("resolveKeyboardResize", () => {
    it.each([
        { key: "ArrowRight", shift: false, rtl: false, expected: 200 + RESIZE_STEP },
        { key: "ArrowLeft", shift: false, rtl: false, expected: 200 - RESIZE_STEP },
        { key: "ArrowRight", shift: true, rtl: false, expected: 200 + RESIZE_STEP_LARGE },
        { key: "ArrowLeft", shift: false, rtl: true, expected: 200 + RESIZE_STEP },
        { key: "ArrowRight", shift: true, rtl: true, expected: 200 - RESIZE_STEP_LARGE },
    ])("$key (shift=$shift, rtl=$rtl) sets $expected", ({ key, shift, rtl, expected }) => {
        expect(resolveKeyboardResize(200, key, shift, rtl, BOUNDS)).toEqual({ kind: "set", width: expected });
    });

    it("clamps at the bounds", () => {
        expect(resolveKeyboardResize(84, "ArrowLeft", true, false, BOUNDS)).toEqual({ kind: "set", width: 80 });
        expect(resolveKeyboardResize(630, "ArrowRight", true, false, BOUNDS)).toEqual({ kind: "set", width: 640 });
    });

    it("maps Enter to fit and Home to reset", () => {
        expect(resolveKeyboardResize(200, "Enter", false, false, BOUNDS)).toEqual({ kind: "fit" });
        expect(resolveKeyboardResize(200, "Home", false, true, BOUNDS)).toEqual({ kind: "reset" });
    });

    it.each(["ArrowUp", "End", "a", " "])("ignores %j", (key) => {
        expect(resolveKeyboardResize(200, key, false, false, BOUNDS)).toBeNull();
    });
});
