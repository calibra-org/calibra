import { describe, expect, it } from "vitest";

import { buildChecklist, normalizeHeaderLoose, resolveInitialMapping, suggestField, suggestMapping } from "./column-mapping";

describe("suggestField", () => {
    it.each([
        ["sku", "sku"],
        ["regular_price", "regular_price"],
        ["Regular Price", "regular_price"],
        ["SALE-PRICE", "sale_price"],
        ["stock_quantity", "stock_quantity"],
        ["﻿sku", "sku"],
    ])("matches the English header %s to %s", (header, key) => {
        expect(suggestField(header)?.key).toBe(key);
    });

    it.each([
        ["کد محصول", "sku"],
        ["نام محصول", "name"],
        ["قیمت", "regular_price"],
        ["قیمت فروش", "sale_price"],
        ["موجودی", "stock_quantity"],
        ["دسته‌بندی", "categories"],
        ["دسته‌بندی‌ها", "categories"],
        ["نام كالا", "name"],
    ])("matches the Persian header %s to %s", (header, key) => {
        expect(suggestField(header)?.key).toBe(key);
    });

    it("returns null for a header no field claims", () => {
        expect(suggestField("رنگ")).toBeNull();
        expect(suggestField("Notes")).toBeNull();
        expect(suggestField("   ")).toBeNull();
    });
});

describe("normalizeHeaderLoose", () => {
    it("folds Arabic letters, Persian digits and invisible marks", () => {
        expect(normalizeHeaderLoose("‏كد ۱‌")).toBe("کد1");
    });
});

describe("suggestMapping", () => {
    it("gives a field to the first header that claims it and leaves later claimants unmapped", () => {
        expect(suggestMapping(["name", "title", "colour"])).toEqual({ name: "name", title: null, colour: null });
    });
});

describe("resolveInitialMapping", () => {
    const headers = ["sku", "name", "colour"];

    it("fills an empty server mapping with suggestions marked as suggested", () => {
        const result = resolveInitialMapping({
            headers,
            serverMapping: { sku: null, name: null, colour: null },
            hasPreset: false,
        });
        expect(result.mapping).toEqual({ sku: "sku", name: "name", colour: null });
        expect(result.origins).toEqual({ sku: "suggested", name: "suggested", colour: "none" });
    });

    it("keeps a preset that maps something, including the columns it deliberately left out", () => {
        const result = resolveInitialMapping({
            headers,
            serverMapping: { sku: "sku", name: null, colour: "name" },
            hasPreset: true,
        });
        expect(result.mapping).toEqual({ sku: "sku", name: null, colour: "name" });
        expect(result.origins).toEqual({ sku: "preset", name: "none", colour: "preset" });
    });

    it("ignores an all-empty preset and suggests instead", () => {
        const result = resolveInitialMapping({
            headers,
            serverMapping: { sku: null, name: null, colour: null },
            hasPreset: true,
        });
        expect(result.mapping.sku).toBe("sku");
        expect(result.origins.sku).toBe("suggested");
    });

    it("never suggests a field the server mapping already uses", () => {
        const result = resolveInitialMapping({
            headers,
            serverMapping: { sku: null, name: null, colour: "sku" },
            hasPreset: false,
        });
        expect(result.mapping).toEqual({ sku: null, name: "name", colour: "sku" });
    });
});

describe("buildChecklist", () => {
    it("always lists name, SKU and regular price in that order, ticking the mapped ones", () => {
        const list = buildChecklist(["a", "b"], { a: "sku", b: null });
        expect(list.items).toEqual([
            { field: "name", need: "create", column: null },
            { field: "sku", need: "match", column: "a" },
            { field: "regular_price", need: "recommended", column: null },
        ]);
        expect(list.canContinue).toBe(true);
    });

    it("blocks continuing when neither a SKU nor a name is mapped", () => {
        expect(buildChecklist(["a"], { a: "regular_price" }).canContinue).toBe(false);
        expect(buildChecklist(["a"], { a: null }).canContinue).toBe(false);
    });

    it("reports a field mapped from several columns with every column", () => {
        const list = buildChecklist(["a", "b", "c"], { a: "name", b: "name", c: "sku" });
        expect(list.duplicates).toEqual([{ field: "name", columns: ["a", "b"] }]);
        expect(list.mappedCount).toBe(3);
    });
});
