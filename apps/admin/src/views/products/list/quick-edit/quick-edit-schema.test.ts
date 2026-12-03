import { describe, expect, it } from "vitest";

import type { AdminProduct } from "#/lib/types";

import { quickEditDefaults, quickEditPayload, quickEditSchema, quickEditScope } from "./quick-edit-schema";

const product = (overrides: Partial<AdminProduct> = {}): AdminProduct =>
    ({
        id: 9,
        sku: "PX9P",
        gtin: null,
        type: "simple",
        status: "publish",
        catalogVisibility: "visible",
        name: { fa: "پیکسل ۹", en: "پیکسل ۹" },
        slug: { fa: "pixel-9", en: "pixel-9" },
        shortDescription: { fa: "کوتاه", en: "کوتاه" },
        regularPrice: 1_999_000,
        salePrice: 1_500_000,
        saleStartsAt: "2026-12-01T20:30:00.000Z",
        saleEndsAt: "2026-12-10T20:29:59.999Z",
        stockStatus: "instock",
        stockRow: { manageStock: true, stockQuantity: 5, stockStatus: "instock", backorders: "no", lowStockThreshold: null },
        featured: false,
        categoryIds: [3],
        tagIds: [],
        brandId: null,
        ...overrides,
    }) as AdminProduct;

describe("quickEditScope", () => {
    it("matches the product page: simple has price and stock, external price only, variable and grouped neither", () => {
        expect(quickEditScope("simple")).toEqual({ ownPrice: true, ownStock: true });
        expect(quickEditScope("external")).toEqual({ ownPrice: true, ownStock: false });
        expect(quickEditScope("variable")).toEqual({ ownPrice: false, ownStock: false });
        expect(quickEditScope("grouped")).toEqual({ ownPrice: false, ownStock: false });
    });
});

describe("quickEditSchema", () => {
    const valid = quickEditDefaults(product(), "fa");

    it("accepts the defaults of a list row", () => {
        expect(quickEditSchema.safeParse(valid).success).toBe(true);
    });

    it("words an empty name with the product page's error key", () => {
        const result = quickEditSchema.safeParse({ ...valid, name: "  " });
        expect(result.success).toBe(false);
        expect(result.error?.issues[0]?.message).toBe("name_required");
    });

    it("rejects a sale price at or above the price, on the sale price", () => {
        const result = quickEditSchema.safeParse({ ...valid, salePriceMinor: 1_999_000 });
        expect(result.success).toBe(false);
        expect(result.error?.issues[0]).toMatchObject({ path: ["salePriceMinor"], message: "sale_price_must_be_below_regular" });
    });
});

describe("quickEditPayload", () => {
    it("sends no stock edit when the stock is unchanged, and keeps the short description as it was", () => {
        const row = product();
        const defaults = quickEditDefaults(row, "fa");
        const payload = quickEditPayload(row, "fa", defaults, { ...defaults, name: " پیکسل ۹ پرو " });
        expect(payload).toMatchObject({ name: "پیکسل ۹ پرو", shortDescription: "کوتاه", sku: "PX9P", gtin: null, stock: null });
    });

    it("sends a tracked quantity change to the inventory edit", () => {
        const row = product();
        const defaults = quickEditDefaults(row, "fa");
        const payload = quickEditPayload(row, "fa", defaults, { ...defaults, stock: { ...defaults.stock, quantity: 9 } });
        expect(payload.stock).toEqual({ variation_id: null, stock_quantity: 9 });
    });

    it("drops the sale window with the sale price", () => {
        const row = product();
        const defaults = quickEditDefaults(row, "fa");
        const payload = quickEditPayload(row, "fa", defaults, { ...defaults, salePriceMinor: null });
        expect(payload).toMatchObject({ salePrice: null, saleStartsAt: null, saleEndsAt: null });
    });

    it("sends a variable product's own price and window back untouched and never its stock", () => {
        const row = product({ type: "variable", stockRow: null });
        const defaults = quickEditDefaults(row, "fa");
        const edited = { ...defaults, regularPriceMinor: 1, salePriceMinor: null, stock: { ...defaults.stock, quantity: 99 } };
        const payload = quickEditPayload(row, "fa", defaults, edited);
        expect(payload).toMatchObject({
            regularPrice: 1_999_000,
            salePrice: 1_500_000,
            saleStartsAt: row.saleStartsAt,
            saleEndsAt: row.saleEndsAt,
            stock: null,
        });
    });
});
