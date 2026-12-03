import { describe, expect, it } from "vitest";

import {
    activeSection,
    buildGridLayout,
    cellOf,
    gridKey,
    moveInGrid,
    moveTab,
    rowAtOffset,
    sectionScrollTop,
} from "./grid-model";

const METRICS = { columns: 3, headingHeight: 20, rowHeight: 40 };
const icons = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}-${i}`);

/**
 * Rows: 0 heading a (top 0) · 1 a0-a2 (20) · 2 a3-a4 (60) · 3 heading b (100) · 4 b0 (120) ·
 * 5 heading c (160) · 6 c0-c2 (180) · 7 c3-c5 (220) · 8 c6 (260); total 300.
 */
const layout = buildGridLayout(
    [
        { id: "a", items: icons("a", 5) },
        { id: "b", items: icons("b", 1) },
        { id: "c", items: icons("c", 7) },
    ],
    METRICS,
);

describe("buildGridLayout", () => {
    it("lays sections out as a heading then rows of `columns` cells", () => {
        expect(layout.rows.map((row) => row.kind)).toEqual([
            "heading",
            "icons",
            "icons",
            "heading",
            "icons",
            "heading",
            "icons",
            "icons",
            "icons",
        ]);
        expect(layout.offsets).toEqual([0, 20, 60, 100, 120, 160, 180, 220, 260]);
        expect(layout.totalHeight).toBe(300);
        expect(layout.sectionRows).toEqual([0, 3, 5]);
        expect(layout.cells).toHaveLength(13);
        expect(layout.cells[4]).toEqual({ name: "a-4", section: 0, row: 2, col: 1 });
    });

    it("gives an icon in two sections two cells", () => {
        const twice = buildGridLayout(
            [
                { id: "recent", items: ["x"] },
                { id: "all", items: ["x", "y"] },
            ],
            METRICS,
        );
        expect(twice.cells.map((cell) => cell.name)).toEqual(["x", "x", "y"]);
        expect(cellOf(twice, "x")).toBe(0);
        expect(cellOf(twice, "x", 1)).toBe(1);
        expect(cellOf(twice, null)).toBe(-1);
    });
});

describe("scroll-spy", () => {
    it("finds the row under an offset", () => {
        expect(rowAtOffset(layout, 0)).toBe(0);
        expect(rowAtOffset(layout, 99)).toBe(2);
        expect(rowAtOffset(layout, 100)).toBe(3);
        expect(rowAtOffset(buildGridLayout([], METRICS), 0)).toBe(-1);
    });

    it("activates the section under the top edge", () => {
        expect(activeSection(layout, 0, 80)).toBe(0);
        expect(activeSection(layout, 99, 80)).toBe(0);
        expect(activeSection(layout, 100, 80)).toBe(1);
        expect(activeSection(layout, 170, 80)).toBe(2);
    });

    it("activates the last section at the very bottom, even when it cannot reach the top", () => {
        const tall = 200;
        expect(activeSection(layout, 100, tall)).toBe(2);
        expect(activeSection(layout, 90, tall)).toBe(0);
    });

    it("keeps a clicked tab while the scroll stays where the click put it", () => {
        const viewport = 200;
        const target = sectionScrollTop(layout, 1, viewport);
        expect(target).toBe(100);
        expect(activeSection(layout, target, viewport, { section: 1, scrollTop: target })).toBe(1);
        expect(activeSection(layout, target - 30, viewport, { section: 1, scrollTop: target })).toBe(0);
    });

    it("scrolls a tab click to its heading, clamped to the scrollable range", () => {
        expect(sectionScrollTop(layout, 0, 80)).toBe(0);
        expect(sectionScrollTop(layout, 2, 80)).toBe(160);
        expect(sectionScrollTop(layout, 2, 200)).toBe(100);
        expect(sectionScrollTop(layout, 9, 80)).toBe(0);
    });
});

describe("keyboard", () => {
    it("maps keys to moves, mirroring left / right in RTL", () => {
        expect(gridKey("ArrowLeft", { rtl: true, ctrl: false })).toBe("next");
        expect(gridKey("ArrowLeft", { rtl: false, ctrl: false })).toBe("previous");
        expect(gridKey("ArrowRight", { rtl: true, ctrl: false })).toBe("previous");
        expect(gridKey("Home", { rtl: false, ctrl: true })).toBe("first");
        expect(gridKey("End", { rtl: false, ctrl: false })).toBe("rowEnd");
        expect(gridKey("a", { rtl: false, ctrl: false })).toBeNull();
    });

    it("steps through cells across sections", () => {
        expect(moveInGrid(layout, 4, "next")).toBe(5);
        expect(moveInGrid(layout, 0, "previous")).toBe(0);
        expect(moveInGrid(layout, 12, "next")).toBe(12);
        expect(moveInGrid(layout, 4, "rowStart")).toBe(3);
        expect(moveInGrid(layout, 0, "rowEnd")).toBe(2);
        expect(moveInGrid(layout, 7, "last")).toBe(12);
        expect(moveInGrid(layout, 7, "first")).toBe(0);
    });

    it("moves up / down by row, skipping headings and clamping to a shorter row", () => {
        expect(moveInGrid(layout, 2, "down")).toBe(4);
        expect(moveInGrid(layout, 4, "down")).toBe(5);
        expect(moveInGrid(layout, 5, "down")).toBe(6);
        expect(moveInGrid(layout, 6, "up")).toBe(5);
        expect(moveInGrid(layout, 12, "down")).toBe(12);
    });

    it("hands focus back to the search from the first row", () => {
        expect(moveInGrid(layout, 1, "up")).toBeNull();
        expect(moveInGrid(layout, -1, "up")).toBeNull();
        expect(moveInGrid(layout, -1, "down")).toBe(0);
    });

    it("pages by icon rows and stops at the edges", () => {
        expect(moveInGrid(layout, 0, "pageDown", 2)).toBe(5);
        expect(moveInGrid(layout, 0, "pageDown", 50)).toBe(12);
        expect(moveInGrid(layout, 12, "pageUp", 2)).toBe(6);
        expect(moveInGrid(layout, 0, "pageUp", 2)).toBe(0);
    });

    it("returns null on an empty grid", () => {
        expect(moveInGrid(buildGridLayout([], METRICS), 0, "next")).toBeNull();
    });

    it("moves between tabs with wrapping, RTL-aware", () => {
        expect(moveTab(0, 5, "ArrowLeft", true)).toBe(1);
        expect(moveTab(0, 5, "ArrowRight", true)).toBe(4);
        expect(moveTab(4, 5, "ArrowRight", false)).toBe(0);
        expect(moveTab(2, 5, "End", false)).toBe(4);
        expect(moveTab(2, 5, "Enter", false)).toBeNull();
    });
});
