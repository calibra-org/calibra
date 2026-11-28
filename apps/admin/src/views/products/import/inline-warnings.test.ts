import { describe, expect, it } from "vitest";

import { deriveInlineWarnings } from "./inline-warnings";

describe("deriveInlineWarnings", () => {
    it("flags every missing key field on an empty mapping", () => {
        expect(deriveInlineWarnings({ a: null })).toEqual([{ kind: "noSku" }, { kind: "noName" }, { kind: "noPrice" }]);
    });

    it("is silent when sku, name and price are each mapped once", () => {
        expect(deriveInlineWarnings({ a: "sku", b: "name", c: "regular_price", d: null })).toEqual([]);
    });

    it("reports a field mapped by more than one column with its count", () => {
        expect(deriveInlineWarnings({ a: "sku", b: "name", c: "regular_price", d: "name", e: "name" })).toEqual([
            { kind: "duplicateField", field: "name", count: 3 },
        ]);
    });
});
