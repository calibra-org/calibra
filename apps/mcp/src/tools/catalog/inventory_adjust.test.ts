import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { inventoryAdjust } from "./inventory_adjust";

const stock = (variation: number | null, quantity: number) => ({
    id: variation ?? 1,
    variation_id: variation,
    stock_quantity: quantity,
    manage_stock: true,
    backorders: "no",
    stock_status: quantity > 0 ? "instock" : "outofstock",
    low_stock_threshold: null,
});

describe("inventory_adjust", () => {
    it("sends adjust_by and set with the reason and answers before / after", async () => {
        const api = stubApi({
            "admin.products.inventory": { data: [stock(null, 3), stock(40, 0)] },
            "admin.products.inventory.update": (request: ApiRequest) => {
                expect(request.body).toEqual({
                    reason: "received",
                    items: [
                        { variation_id: null, adjust_by: 12 },
                        { variation_id: 40, stock_quantity: 5 },
                    ],
                });
                return { data: [stock(null, 15), stock(40, 5)] };
            },
        });
        const out = await runOk(
            inventoryAdjust,
            { product: 12, reason: "received", items: [{ adjust_by: 12 }, { variation_id: 40, set: 5 }] },
            makeCtx(api),
        );
        expect(out.items).toEqual([
            {
                variation_id: null,
                before: { quantity: 3, manage_stock: true, status: "instock" },
                after: { quantity: 15, manage_stock: true, status: "instock" },
            },
            {
                variation_id: 40,
                before: { quantity: 0, manage_stock: true, status: "outofstock" },
                after: { quantity: 5, manage_stock: true, status: "instock" },
            },
        ]);
    });

    it("refuses set together with adjust_by before calling the API", async () => {
        const api = stubApi({});
        await expect(
            inventoryAdjust.handler(
                inventoryAdjust.input.parse({ product: 12, reason: "recount", items: [{ set: 1, adjust_by: 2 }] }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "INVALID_INPUT", field: "items.0" } });
        expect(api.calls).toHaveLength(0);
    });

    it("maps a stock that would go negative to INVALID_INPUT", async () => {
        const api = stubApi({
            "admin.products.inventory": { data: [stock(null, 1)] },
            "admin.products.inventory.update": () => {
                throw mapApiError(
                    { status: 422, body: { errors: [{ code: "E_STOCK_NEGATIVE", message: "منفی" }] } },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            inventoryAdjust.handler(
                inventoryAdjust.input.parse({ product: 12, reason: "damaged", items: [{ adjust_by: -3 }] }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "INVALID_INPUT", message: "منفی" } });
    });
});
