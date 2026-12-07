import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { productCreate } from "./product_create";

describe("product_create", () => {
    it("creates a draft with Rial prices, the Persian translation and stock", async () => {
        const api = stubApi({
            "admin.products.store": (request: ApiRequest) => {
                expect(request.body).toEqual({
                    type: "simple",
                    status: "draft",
                    translations: [{ locale: "fa", name: "کیف", short_description: "دست‌دوز" }],
                    regular_price: 2_500_000,
                    sale_price: 2_000_000,
                    sku: "BAG-2",
                    brand_ids: [4],
                });
                return { data: { id: 31, name: "کیف", status: "draft", regular_price: 2_500_000 } };
            },
            "admin.products.inventory.update": (request: ApiRequest) => {
                expect(request).toMatchObject({ path: "/api/v1/admin/products/31/inventory", operationIndex: 1 });
                expect(request.body).toEqual({ items: [{ variation_id: null, manage_stock: true, stock_quantity: 5 }] });
                return { data: [] };
            },
        });
        const out = await runOk(
            productCreate,
            {
                name: "کیف",
                price: { amount: 250_000, unit: "toman" },
                sale_price: { amount: 2_000_000, unit: "rial" },
                sku: "BAG-2",
                short_description: "دست‌دوز",
                brand_id: 4,
                stock: { manage: true, quantity: 5 },
                request_id: "retry-key-1",
            },
            makeCtx(api),
        );
        expect(out).toMatchObject({
            product: { id: 31, status: "draft", price: { rial: 2_500_000, toman: 250_000 } },
            stock_set: true,
            admin_url: "https://dashboard.raayti.test/volta/products/31",
            shop: { slug: "volta", name: "ولتا" },
        });
    });

    it("refuses a fractional Rial amount", async () => {
        const api = stubApi({});
        await expect(
            productCreate.handler(
                productCreate.input.parse({ name: "x", price: { amount: 10.25, unit: "toman" } }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "INVALID_MONEY", field: "price" } });
        expect(api.calls).toHaveLength(0);
    });

    it("maps a DLP refusal of the description to FIELD_NOT_ALLOWED", async () => {
        const api = stubApi({
            "admin.products.store": () => {
                throw mapApiError(
                    {
                        status: 422,
                        body: {
                            errors: [{ code: "E_MCP_FIELD_FORBIDDEN", field: "translations.0.description", reason: "phone" }],
                        },
                    },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            productCreate.handler(productCreate.input.parse({ name: "x", description_html: "۰۹۱۲۱۲۳۴۵۶۷" }), makeCtx(api)),
        ).rejects.toMatchObject({ payload: { code: "FIELD_NOT_ALLOWED", field: "translations.0.description" } });
    });
});
