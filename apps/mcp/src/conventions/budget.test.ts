import { describe, expect, it } from "vitest";

import { capText, fitItems, TEXT_MAX_CHARS } from "./budget";

const build = (kept: readonly string[]) => ({ items: [...kept] });

describe("response budget", () => {
    it("keeps everything that fits", () => {
        expect(fitItems(["a", "b"], build, 1_000)).toEqual({ kept: ["a", "b"], truncated: false });
    });

    it("keeps the longest prefix under the budget", () => {
        const items = Array.from({ length: 50 }, (_, index) => `item-${index}-${"x".repeat(80)}`);
        const fitted = fitItems(items, build, 1_000);
        expect(fitted.truncated).toBe(true);
        expect(fitted.kept.length).toBeGreaterThan(0);
        expect(JSON.stringify(build(fitted.kept)).length).toBeLessThanOrEqual(1_000);
        expect(JSON.stringify(build(items.slice(0, fitted.kept.length + 1))).length).toBeGreaterThan(1_000);
        expect(fitted.kept).toEqual(items.slice(0, fitted.kept.length));
    });

    it("still returns one oversized item under the hard cap", () => {
        expect(fitItems(["x".repeat(2_000)], build, 1_000)).toEqual({ kept: ["x".repeat(2_000)], truncated: true });
    });

    it("caps text blocks", () => {
        expect(capText("x".repeat(5_000))).toHaveLength(TEXT_MAX_CHARS);
        expect(capText("short")).toBe("short");
    });
});
