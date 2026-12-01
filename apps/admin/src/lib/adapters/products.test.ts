import type { AdminSchemas } from "@calibra/sdk";
import { describe, expect, it } from "vitest";

import { toAdminProduct, toStockStatus } from "./products";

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
