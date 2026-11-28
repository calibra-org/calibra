import { describe, expect, it } from "vitest";

import { inlineArrow } from "./rtl-keys";

describe("inlineArrow", () => {
    it.each([
        ["ArrowRight", "ltr", "end"],
        ["ArrowLeft", "ltr", "start"],
        ["ArrowRight", "rtl", "start"],
        ["ArrowLeft", "rtl", "end"],
    ] as const)("%s in %s moves toward the inline %s", (key, direction, expected) => {
        expect(inlineArrow(key, direction)).toBe(expected);
    });

    it("ignores non-horizontal keys", () => {
        expect(inlineArrow("ArrowDown", "rtl")).toBeNull();
        expect(inlineArrow("Enter", "ltr")).toBeNull();
    });
});
