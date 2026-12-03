import { computeSheetPeek } from "@raayti/panel-kit/sheets";
import { describe, expect, test } from "vitest";

describe("computeSheetPeek", () => {
    test("the top layer (nothing above) has no peek", () => {
        expect(computeSheetPeek(0, "28rem", "28rem")).toBeUndefined();
    });

    test("one level buried under an equal-width layer steps out by one offset", () => {
        expect(computeSheetPeek(1, "28rem", "28rem")).toBe("max(0rem, calc(1 * 1.5rem - (28rem - 28rem)))");
    });

    test("scales with the number of levels above", () => {
        expect(computeSheetPeek(2, "28rem", "36rem")).toBe("max(0rem, calc(2 * 1.5rem - (28rem - 36rem)))");
    });

    test("a full-width preset is measured as the viewport width", () => {
        expect(computeSheetPeek(1, "none", "28rem")).toBe("max(0rem, calc(1 * 1.5rem - (100vw - 28rem)))");
    });
});
