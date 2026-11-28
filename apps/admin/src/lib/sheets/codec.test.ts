import { describe, expect, test } from "vitest";

import {
    closeSheetLayer,
    NEW_ENTITY,
    openSheetLayer,
    parseSheetStack,
    type SheetStackEntry,
    serializeSheetStack,
    sheetStackEquals,
} from "./codec";

const preview: SheetStackEntry = { sheet: "orders.preview", entity: "42" };
const brand: SheetStackEntry = { sheet: "taxonomy.detail", entity: "brand:7" };
const create: SheetStackEntry = { sheet: "customers.create", entity: NEW_ENTITY };

describe("parseSheetStack", () => {
    test.each([
        ["empty string", "", []],
        ["single layer", "orders.preview~42", [preview]],
        ["ordered stack", "orders.preview~42,taxonomy.detail~brand:7", [preview, brand]],
        ["reserved new entity", "customers.create~new", [create]],
        ["entity containing ~ splits on the first one", "a~b~c", [{ sheet: "a", entity: "b~c" }]],
    ] as const)("%s", (_label, raw, expected) => {
        expect(parseSheetStack(raw)).toEqual(expected);
    });

    test.each([
        ["no separator", "orders.preview"],
        ["empty sheet id", "~42"],
        ["empty entity", "orders.preview~"],
        ["empty segment", ","],
    ])("drops a malformed segment: %s", (_label, segment) => {
        expect(parseSheetStack(`${segment},taxonomy.detail~brand:7`)).toEqual([brand]);
    });

    test("keeps the first occurrence of a duplicate sheet id", () => {
        expect(parseSheetStack("orders.preview~1,taxonomy.detail~brand:7,orders.preview~2")).toEqual([
            { sheet: "orders.preview", entity: "1" },
            brand,
        ]);
    });
});

describe("serializeSheetStack", () => {
    test("is the inverse of parse for well-formed stacks", () => {
        const stack = [preview, brand, create];
        expect(parseSheetStack(serializeSheetStack(stack))).toEqual(stack);
    });

    test("serializes an empty stack to an empty string", () => {
        expect(serializeSheetStack([])).toBe("");
    });
});

describe("sheetStackEquals", () => {
    test("equal for same layers in the same order", () => {
        expect(sheetStackEquals([preview, brand], [{ ...preview }, { ...brand }])).toBe(true);
    });

    test.each([
        ["different length", [preview], [preview, brand]],
        ["different order", [preview, brand], [brand, preview]],
        ["different entity", [preview], [{ ...preview, entity: "43" }]],
    ])("not equal: %s", (_label, a, b) => {
        expect(sheetStackEquals(a, b)).toBe(false);
    });
});

describe("closeSheetLayer", () => {
    test("removes the layer and everything above it", () => {
        expect(closeSheetLayer([preview, brand, create], "taxonomy.detail")).toEqual([preview]);
    });

    test("closing the root empties the stack", () => {
        expect(closeSheetLayer([preview, brand], "orders.preview")).toEqual([]);
    });

    test("closing an id that isn't open returns an equal copy", () => {
        const stack = [preview];
        const next = closeSheetLayer(stack, "customers.create");
        expect(next).toEqual(stack);
        expect(next).not.toBe(stack);
    });
});

describe("openSheetLayer", () => {
    test("page-level open starts a fresh single-layer stack", () => {
        expect(openSheetLayer([preview, brand], -1, create)).toEqual([create]);
    });

    test("opening from a layer pushes above it and drops anything already above", () => {
        expect(openSheetLayer([preview, brand], 0, create)).toEqual([preview, create]);
    });

    test("opening from the top layer pushes a new top", () => {
        expect(openSheetLayer([preview], 0, brand)).toEqual([preview, brand]);
    });

    test("re-opening an id in the kept prefix collapses to it with the new entity", () => {
        expect(openSheetLayer([preview, brand], 1, { sheet: "orders.preview", entity: "43" })).toEqual([
            { sheet: "orders.preview", entity: "43" },
        ]);
    });

    test("re-opening the caller's own id replaces its entity in place", () => {
        expect(openSheetLayer([brand, preview], 1, { sheet: "orders.preview", entity: "43" })).toEqual([
            brand,
            { sheet: "orders.preview", entity: "43" },
        ]);
    });
});
