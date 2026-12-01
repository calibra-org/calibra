import type { AdminSchemas } from "@calibra/sdk";
import { describe, expect, it } from "vitest";

import { toAdminProduct, toProductStockRow, toStockStatus } from "./products";

type SdkAdminProduct = AdminSchemas["schemas"]["AdminProduct"];

function sdkProduct(overrides: Record<string, unknown> = {}): SdkAdminProduct {
    return {
        id: 1,
        type: "variable",
        status: "publish",
        is_favorite: false,
        name: "گوشی",
        slug: "phone",
        regular_price: 1_000_000,
        sale_price: null,
        ...overrides,
    } as unknown as SdkAdminProduct;
}

describe("toStockStatus", () => {
    it.each([
        ["in_stock", "instock"],
        ["out_of_stock", "outofstock"],
        ["on_backorder", "onbackorder"],
        [null, "instock"],
        [undefined, "instock"],
        ["garbage", "instock"],
    ] as const)("%s → %s", (input, expected) => {
        expect(toStockStatus(input)).toBe(expected);
    });
});

describe("toAdminProduct stock", () => {
    it("takes the API's product-level status, not the summed quantity", () => {
        /** One variation left in stock: the total is low but the product is in stock, never "out". */
        const product = toAdminProduct(
            sdkProduct({
                stock_status: "in_stock",
                inventory: { total: 0, low_stock: false, locations: [] },
            }),
        );
        expect(product.stockStatus).toBe("instock");
    });

    it("reports sold out only when the API says so", () => {
        const product = toAdminProduct(
            sdkProduct({
                stock_status: "out_of_stock",
                inventory: { total: 0, low_stock: false, locations: [] },
            }),
        );
        expect(product.stockStatus).toBe("outofstock");
        expect(product.stockQuantity).toBe(0);
    });

    it("keeps backorder as its own state and passes the low-stock flag through", () => {
        const backorder = toAdminProduct(sdkProduct({ stock_status: "on_backorder", inventory: { total: 0, locations: [] } }));
        expect(backorder.stockStatus).toBe("onbackorder");

        const low = toAdminProduct(
            sdkProduct({ stock_status: "in_stock", inventory: { total: 3, low_stock: true, locations: [] } }),
        );
        expect(low.lowStock).toBe(true);
    });
});

describe("toProductStockRow", () => {
    it("reads the product-level row's editable settings", () => {
        expect(
            toProductStockRow([
                {
                    location_id: null,
                    stock_quantity: 7,
                    manage_stock: true,
                    backorders: "notify",
                    stock_status: "instock",
                    low_stock_threshold: 2,
                },
            ]),
        ).toEqual({ manageStock: true, stockQuantity: 7, stockStatus: "instock", backorders: "notify", lowStockThreshold: 2 });
    });

    it("is null without a product-level row, and normalizes unknown values", () => {
        expect(toProductStockRow(undefined)).toBeNull();
        expect(toProductStockRow([{ location_id: 4, stock_quantity: 1 }])).toBeNull();
        expect(toProductStockRow([{ location_id: null, backorders: "maybe", stock_status: "?" }])).toEqual({
            manageStock: false,
            stockQuantity: 0,
            stockStatus: "instock",
            backorders: "no",
            lowStockThreshold: null,
        });
    });

    it("feeds the list row's stockRow", () => {
        const product = toAdminProduct(
            sdkProduct({
                type: "simple",
                stock_status: "out_of_stock",
                inventory: {
                    total: 0,
                    locations: [{ location_id: null, stock_quantity: 0, manage_stock: true, stock_status: "outofstock" }],
                },
            }),
        );
        expect(product.manageStock).toBe(true);
        expect(product.stockRow?.stockQuantity).toBe(0);
    });
});
