import { describe, expect, it } from "vitest";

import { GLYPH_PATHS, glyphPath } from "./glyph-paths";

const icon = (node: readonly (readonly [string, Record<string, string | number>])[]) => ({ __iconData: { node } });

describe("glyph paths", () => {
    it("reads every hero glyph from the installed lucide", () => {
        for (const [name, d] of Object.entries(GLYPH_PATHS)) {
            expect(d, name).toMatch(/^[Mm]/);
            expect(d.length, name).toBeGreaterThanOrEqual(8);
        }
    });

    it("joins path shapes, pinning a leading relative move to the origin", () => {
        expect(
            glyphPath(
                icon([
                    ["path", { d: "M18 6 6 18" }],
                    ["path", { d: "m6 6 12 12" }],
                ]),
            ),
        ).toBe("M18 6 6 18M0 0m6 6 12 12");
    });

    it("draws a rounded rect clockwise with its corner arcs", () => {
        expect(glyphPath(icon([["rect", { x: 2, y: 4, width: 20, height: 16, rx: 2 }]]))).toBe(
            "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2Z",
        );
    });

    it("draws circles, lines and point lists", () => {
        expect(glyphPath(icon([["circle", { cx: 12, cy: 12, r: 10 }]]))).toBe("M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z");
        expect(glyphPath(icon([["line", { x1: 2, x2: 22, y1: 10, y2: 10 }]]))).toBe("M2 10L22 10");
        expect(glyphPath(icon([["polyline", { points: "16 7 22 7 22 13" }]]))).toBe("M16 7L22 7L22 13");
        expect(glyphPath(icon([["polygon", { points: "1,2 3,4 5,6" }]]))).toBe("M1 2L3 4L5 6Z");
    });

    it("fails loudly when lucide stops shipping the shape data", () => {
        expect(() => glyphPath({})).toThrow();
        expect(() => glyphPath(icon([["text", {}]]))).toThrow();
    });
});
