import { describe, expect, it } from "vitest";

import { presetOf, presetValue, recentMonths, recentYears } from "./date-model";
import {
    buildFolderTree,
    dragIds,
    gridStep,
    type MediaFolder,
    parseDragIds,
    scopeFromSearch,
    scopeQuery,
    sortQuery,
    writeScope,
} from "./library-model";

const folder = (id: number, parentId: number | null, position: number): MediaFolder => ({
    id,
    parentId,
    name: `f${id}`,
    position,
    mediaCount: 0,
});

describe("scopes", () => {
    it("map to the list params and round-trip through the URL", () => {
        expect(scopeQuery({ kind: "all" })).toEqual({});
        expect(scopeQuery({ kind: "unfiled" })).toEqual({ folder: "unfiled" });
        expect(scopeQuery({ kind: "folder", id: 7 })).toEqual({ folder: "7" });
        expect(scopeQuery({ kind: "group", group: "banners" })).toEqual({ group: "banners" });

        const params = writeScope(new URLSearchParams("view=list&group=pages"), { kind: "folder", id: 3 });
        expect(params.toString()).toBe("view=list&folder=3");
        expect(scopeFromSearch(params)).toEqual({ kind: "folder", id: 3 });
        expect(scopeFromSearch(new URLSearchParams("group=unused"))).toEqual({ kind: "group", group: "unused" });
        expect(scopeFromSearch(new URLSearchParams("group=nope&folder=-1"))).toEqual({ kind: "all" });
    });
});

describe("buildFolderTree", () => {
    it("nests one level and orders by position", () => {
        const tree = buildFolderTree([
            folder(3, 1, 1),
            folder(1, null, 1),
            folder(2, null, 0),
            folder(4, 1, 0),
            folder(5, 99, 0),
        ]);
        expect(tree.map((node) => [node.folder.id, node.children.map((child) => child.id)])).toEqual([
            [2, []],
            [5, []],
            [1, [4, 3]],
        ]);
    });
});

describe("sortQuery", () => {
    it("has a stable tiebreak for every order", () => {
        expect(sortQuery("largest")).toEqual([
            { field: "size_bytes", dir: "desc" },
            { field: "id", dir: "desc" },
        ]);
        expect(sortQuery("name")[0]).toEqual({ field: "filename", dir: "asc" });
    });
});

describe("date presets", () => {
    /** 2026-12-03 is ۱۲ آذر ۱۴۰۵. */
    const now = new Date("2026-12-03T09:00:00Z");

    it("speak Jalali in fa", () => {
        expect(presetValue("today", "fa", now)).toEqual({
            calendar: "jalali",
            operator: "within",
            granularity: "day",
            start: "1405-09-12",
            end: "1405-09-12",
        });
        expect(presetValue("last7", "fa", now)).toMatchObject({ start: "1405-09-06", end: "1405-09-12" });
        expect(presetValue("thisMonth", "fa", now)).toMatchObject({ granularity: "month", value: "1405-09" });
        expect(presetValue("lastMonth", "fa", now)).toMatchObject({ value: "1405-08" });
        expect(recentMonths("fa", 3, now).map((value) => (value.operator === "in" ? value.value : ""))).toEqual([
            "1405-07",
            "1405-06",
            "1405-05",
        ]);
        expect(recentYears("fa", 2, now).map((value) => (value.operator === "in" ? value.value : ""))).toEqual(["1405", "1404"]);
    });

    it("recognise a value that is a preset", () => {
        expect(presetOf(presetValue("last30", "fa", now), "fa", now)).toBe("last30");
        expect(presetOf(recentMonths("fa", 1, now)[0]!, "fa", now)).toBeNull();
    });
});

describe("drag and drop", () => {
    it("drags the selection when the tile is part of it", () => {
        expect(dragIds(2, new Set([1, 2]))).toEqual([1, 2]);
        expect(dragIds(3, new Set([1, 2]))).toEqual([3]);
        expect(parseDragIds("4,x,5,-1,")).toEqual([4, 5]);
    });
});

describe("gridStep", () => {
    it("moves by rows and in reading order, never off the grid", () => {
        expect(gridStep("ArrowDown", 1, 6, 20, true)).toBe(7);
        expect(gridStep("ArrowUp", 1, 6, 20, true)).toBeNull();
        expect(gridStep("ArrowLeft", 1, 6, 20, true)).toBe(2);
        expect(gridStep("ArrowRight", 1, 6, 20, false)).toBe(2);
        expect(gridStep("End", 1, 6, 20, true)).toBe(19);
        expect(gridStep("Enter", 1, 6, 20, true)).toBeNull();
    });
});
