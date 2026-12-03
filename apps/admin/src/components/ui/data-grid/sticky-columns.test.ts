import { describe, expect, it } from "vitest";

import { buildStickyPlan, resolveStickyCell, resolveStickyHeader, stickyInset } from "./sticky-columns";

const columns = [
    { id: "select", size: 44 },
    { id: "favorite", size: 40 },
    { id: "name", size: 240 },
    { id: "sku", size: 120 },
    { id: "status", size: 100 },
    { id: "actions", size: 56 },
];

describe("buildStickyPlan", () => {
    const plan = buildStickyPlan(columns, { start: ["select", "favorite", "name"], end: ["status", "actions"] });

    it("records the pinned columns between each column and its edge", () => {
        expect(plan.get("select")?.offsetColumns).toEqual([]);
        expect(plan.get("favorite")?.offsetColumns).toEqual(["select"]);
        expect(plan.get("name")?.offsetColumns).toEqual(["select", "favorite"]);
        expect(plan.get("actions")?.offsetColumns).toEqual([]);
        expect(plan.get("status")?.offsetColumns).toEqual(["actions"]);
    });

    it("keeps the pixel offsets in step with the recorded columns", () => {
        expect(plan.get("name")?.offsetPx).toBe(84);
        expect(plan.get("status")?.offsetPx).toBe(56);
    });

    it("marks the column nearest the scrollable band as the edge", () => {
        expect(plan.get("name")?.isEdge).toBe(true);
        expect(plan.get("favorite")?.isEdge).toBe(false);
        expect(plan.get("status")?.isEdge).toBe(true);
        expect(plan.get("actions")?.isEdge).toBe(false);
        expect(plan.has("sku")).toBe(false);
    });

    it("skips pinned ids that are not visible", () => {
        const partial = buildStickyPlan(
            columns.filter((c) => c.id !== "favorite"),
            { start: ["select", "favorite", "name"] },
        );
        expect(partial.get("name")?.offsetColumns).toEqual(["select"]);
    });
});

describe("stickyInset", () => {
    const plan = buildStickyPlan(columns, { start: ["select", "favorite", "name"], end: ["actions"] });

    it("is zero for the first column on each side", () => {
        expect(stickyInset(plan.get("select")!)).toBe("0px");
        expect(stickyInset(plan.get("actions")!)).toBe("0px");
    });

    /** Offsets follow the width variables, so a resize commit never rewrites a cell's style string. */
    it("sums the width variables of the columns before it", () => {
        expect(stickyInset(plan.get("favorite")!)).toBe("calc((var(--col-select-size, 0)) * 1px)");
        expect(stickyInset(plan.get("name")!)).toBe("calc((var(--col-select-size, 0) + var(--col-favorite-size, 0)) * 1px)");
    });

    it("is what the cell and header styles use", () => {
        const placement = plan.get("name")!;
        expect(resolveStickyCell(placement)?.style.insetInlineStart).toBe(stickyInset(placement));
        expect(resolveStickyHeader(placement)?.style.insetInlineStart).toBe(stickyInset(placement));
        expect(resolveStickyCell(plan.get("actions")!)?.style.insetInlineEnd).toBe("0px");
    });
});

describe("edge shadow", () => {
    const plan = buildStickyPlan(columns, { start: ["select", "name"], end: ["actions"] });

    it("is drawn only by edge columns, from the container's scroll attributes", () => {
        expect(resolveStickyCell(plan.get("name")!)?.className).toContain("[[data-x-scroll-start]_&]:after:opacity-100");
        expect(resolveStickyCell(plan.get("actions")!)?.className).toContain("[[data-x-scroll-end]_&]:after:opacity-100");
        expect(resolveStickyCell(plan.get("select")!)?.className).not.toContain("x-scroll");
    });

    it("keeps the edge data attribute", () => {
        expect(resolveStickyCell(plan.get("name")!)?.dataAttrs).toEqual({
            "data-sticky": "start",
            "data-sticky-edge-position": "edge",
        });
    });

    /** The header's opaque band, rule and separator come from `TABLE_HEAD_CLASS`; a pinned cell must not repaint them. */
    it("keeps the header band on pinned header cells (no fill of its own, no backdrop blur)", () => {
        const header = resolveStickyHeader(plan.get("name")!)?.className ?? "";
        expect(header.split(" ")).toContain("sticky");
        expect(header).not.toMatch(/(^|\s)bg-(card|muted|inset|background)/);
        expect(header).not.toContain("backdrop-blur");
    });
});
