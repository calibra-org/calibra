import { describe, expect, it } from "vitest";

import {
    defaultTableLayout,
    fitOrder,
    fitPinning,
    isLayoutCustom,
    legacyStorageKeys,
    mergeOrder,
    migrateLegacyLayout,
    parseStoredLayout,
    pinColumn,
    pinSideOf,
    resolveColumnOrder,
    serializeLayout,
    type TableLayout,
} from "./table-layout";
import { DENSITY_CLASSES, ROW_HEIGHTS, tableRowLines } from "./types";

const COLUMNS = ["select", "name", "sku", "stock", "price", "actions"];

function storage(entries: Record<string, unknown>) {
    return (key: string) => (key in entries ? JSON.stringify(entries[key]) : null);
}

describe("fitOrder", () => {
    it("is the definition order when nothing is saved", () => {
        expect(fitOrder(COLUMNS, [])).toEqual(COLUMNS);
    });

    it("drops ids the table no longer has and de-duplicates", () => {
        expect(fitOrder(["a", "b"], ["b", "gone", "a", "b"])).toEqual(["b", "a"]);
    });

    it("slots a new column in after the column it follows in the definition", () => {
        expect(fitOrder(COLUMNS, ["price", "name", "sku", "select", "actions"])).toEqual([
            "price",
            "name",
            "sku",
            "stock",
            "select",
            "actions",
        ]);
    });

    it("puts a new leading column first when nothing before it survived", () => {
        expect(fitOrder(["new", "a", "b"], ["b", "a"])).toEqual(["new", "b", "a"]);
    });

    it("migrates a legacy middle-only order: pinned ids return beside their neighbours", () => {
        expect(fitOrder(COLUMNS, ["stock", "name", "sku", "price"])).toEqual([
            "select",
            "stock",
            "name",
            "sku",
            "price",
            "actions",
        ]);
    });
});

describe("fitPinning", () => {
    it("drops unknown ids, duplicates, and an end pin that is already pinned to the start", () => {
        expect(fitPinning(COLUMNS, { start: ["select", "ghost", "select", "name"], end: ["name", "actions"] })).toEqual({
            start: ["select", "name"],
            end: ["actions"],
        });
    });

    it("treats missing sides as empty", () => {
        expect(fitPinning(COLUMNS, {})).toEqual({ start: [], end: [] });
    });
});

describe("resolveColumnOrder", () => {
    it("places start pins, then the fitted middle (new ids after their definition neighbour), then end pins", () => {
        expect(resolveColumnOrder(COLUMNS, ["price", "stock"], { start: ["select", "sku"], end: ["actions"] })).toEqual([
            "select",
            "sku",
            "name",
            "price",
            "stock",
            "actions",
        ]);
    });

    it("keeps a pinned cluster in its listed order, not the saved order", () => {
        expect(resolveColumnOrder(COLUMNS, [], { start: ["name", "select"], end: [] })).toEqual([
            "name",
            "select",
            "sku",
            "stock",
            "price",
            "actions",
        ]);
    });
});

describe("mergeOrder", () => {
    it("adopts the incoming order when nothing is stored", () => {
        expect(mergeOrder([], ["b", "a"])).toEqual(["b", "a"]);
    });

    it("rewrites only the slots of the ids it was given", () => {
        expect(mergeOrder(["select", "a", "locked", "b", "c"], ["c", "a", "b"])).toEqual(["select", "c", "locked", "a", "b"]);
    });

    it("replaces outright when given every id", () => {
        expect(mergeOrder(["a", "b", "c"], ["c", "b", "a"])).toEqual(["c", "b", "a"]);
    });

    it("appends ids it has never stored", () => {
        expect(mergeOrder(["a", "b"], ["b", "new", "a"])).toEqual(["b", "a", "new"]);
    });
});

describe("pinColumn", () => {
    const pins = { start: ["select", "name"], end: ["actions"] };

    it("joins the start cluster on the side nearest the scrolling band", () => {
        expect(pinColumn(pins, "sku", "start")).toEqual({ start: ["select", "name", "sku"], end: ["actions"] });
    });

    it("joins the end cluster on the side nearest the scrolling band", () => {
        expect(pinColumn(pins, "sku", "end")).toEqual({ start: ["select", "name"], end: ["sku", "actions"] });
    });

    it("moves a column across clusters and unpins", () => {
        expect(pinColumn(pins, "name", "end")).toEqual({ start: ["select"], end: ["name", "actions"] });
        expect(pinColumn(pins, "name", "none")).toEqual({ start: ["select"], end: ["actions"] });
    });

    it("reports the side a column sits on", () => {
        expect(pinSideOf(pins, "name")).toBe("start");
        expect(pinSideOf(pins, "actions")).toBe("end");
        expect(pinSideOf(pins, "sku")).toBe("none");
    });
});

describe("parseStoredLayout / serializeLayout", () => {
    it("round-trips every field", () => {
        const layout: TableLayout = {
            order: ["b", "a"],
            widths: { a: 120 },
            visible: { b: false },
            pinStart: ["a"],
            pinEnd: [],
            density: "compact",
        };
        expect(parseStoredLayout(serializeLayout(layout))).toEqual(layout);
    });

    it("keeps well-formed fields and defaults the corrupt ones", () => {
        const raw = JSON.stringify({ v: 1, order: "nope", widths: { a: 100, b: "wide" }, density: "huge" });
        expect(parseStoredLayout(raw, { density: "cozy", visible: { x: false } })).toEqual({
            order: [],
            widths: { a: 100 },
            visible: { x: false },
            density: "cozy",
        });
    });

    it.each([null, "not json", JSON.stringify({ v: 2, order: [] }), JSON.stringify([1])])("rejects %s", (raw) => {
        expect(parseStoredLayout(raw)).toBeUndefined();
    });
});

describe("migrateLegacyLayout", () => {
    const keys = legacyStorageKeys("products");

    it("folds the four legacy keys into one layout", () => {
        const read = storage({
            [keys.density]: "compact",
            [keys.visible]: { tags: true },
            [keys.order]: ["sku", "name"],
            [keys.widths]: { name: 300 },
        });
        expect(migrateLegacyLayout("products", read)).toEqual({
            order: ["sku", "name"],
            widths: { name: 300 },
            visible: { tags: true },
            density: "compact",
        });
    });

    it("fills the keys that were never written from the defaults", () => {
        const read = storage({ [keys.widths]: { name: 300 } });
        expect(migrateLegacyLayout("products", read, { density: "cozy", visible: { tags: false } })).toEqual({
            order: [],
            widths: { name: 300 },
            visible: { tags: false },
            density: "cozy",
        });
    });

    it("returns undefined for a table that never stored anything (or only garbage)", () => {
        expect(migrateLegacyLayout("products", storage({}))).toBeUndefined();
        expect(migrateLegacyLayout("products", storage({ [keys.density]: "giant" }))).toBeUndefined();
    });

    it("leaves pinning undefined so the page default keeps applying", () => {
        const migrated = migrateLegacyLayout("products", storage({ [keys.order]: ["a"] }));
        expect(migrated?.pinStart).toBeUndefined();
        expect(migrated?.pinEnd).toBeUndefined();
    });
});

describe("isLayoutCustom", () => {
    const defaults = { density: "cozy" as const, visible: { tags: false } };

    it("is false for the page defaults", () => {
        expect(isLayoutCustom(defaultTableLayout(defaults), defaults)).toBe(false);
    });

    it.each<[string, Partial<TableLayout>]>([
        ["order", { order: ["a"] }],
        ["widths", { widths: { a: 1 } }],
        ["visibility", { visible: { tags: true } }],
        ["pins", { pinStart: [] }],
        ["density", { density: "compact" }],
    ])("is true once %s changes", (_label, patch) => {
        expect(isLayoutCustom({ ...defaultTableLayout(defaults), ...patch }, defaults)).toBe(true);
    });
});

describe("row lines", () => {
    const cols = [{ id: "name", meta: { lines: 2 } }, { id: "status" }, { id: "price", meta: { cellClassName: "text-end" } }];

    it("makes every row two-line when a visible column stacks two lines", () => {
        expect(tableRowLines(cols)).toBe(2);
        expect(tableRowLines(cols, { status: false })).toBe(2);
    });

    it("drops back to one line when the two-line column is hidden or absent", () => {
        expect(tableRowLines(cols, { name: false })).toBe(1);
        expect(tableRowLines(cols.slice(1))).toBe(1);
        expect(tableRowLines([])).toBe(1);
    });

    it.each([
        ["compact", 36, 48],
        ["cozy", 44, 56],
        ["comfortable", 52, 64],
    ] as const)("sizes %s rows at %ipx for one line and %ipx for two", (density, one, two) => {
        expect(ROW_HEIGHTS[density][1]).toBe(one);
        expect(ROW_HEIGHTS[density][2]).toBe(two);
    });

    it("gives every density and line count its own row class, and two lines a 40px clamp", () => {
        const rows = Object.values(DENSITY_CLASSES).flatMap((entry) => [entry.row[1], entry.row[2]]);
        expect(new Set(rows).size).toBe(rows.length);
        for (const entry of Object.values(DENSITY_CLASSES)) expect(entry.clamp[2]).toBe("max-h-10");
    });
});
