import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { PRODUCT } from "../../testing/catalog";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { productGet } from "./product_get";

describe("product_get", () => {
    it("reads a product by id with prices in Rial and Toman and dates in Jalali", async () => {
        const api = stubApi({ "admin.products.show": { data: PRODUCT } });
        const out = await runOk(productGet, { product: 12 }, makeCtx(api));
        expect(api.calls.map((call) => call.path)).toEqual(["/api/v1/admin/products/12"]);
        expect(out).toMatchObject({
            id: 12,
            name: "کیف چرمی",
            price: { rial: 25_000_000, toman: 2_500_000 },
            effective_price: { toman: 2_000_000 },
            stock: { status: "instock", quantity: 7, managed: true },
            categories: [{ id: 3, name: "کیف" }],
            updated_at: "2026-12-06T10:00:00.000+00:00",
            admin_url: "https://dashboard.raayti.test/volta/products/12",
        });
        expect(out.sale_window.from.jalali).toBe("1405-09-10");
        expect(out.description).toBeUndefined();
    });

    it("resolves a SKU and adds the requested parts", async () => {
        const api = stubApi({
            "admin.products.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({ "filter[]": ["sku:eq:BAG-1"], with_trashed: true });
                return { data: [{ id: 12, sku: "BAG-1" }], meta: { total: 1 } };
            },
            "admin.products.show": { data: PRODUCT },
            "admin.variations.index": {
                data: [
                    {
                        id: 40,
                        sku: "BAG-1-R",
                        status: "active",
                        regular_price: 26_000_000,
                        attribute_pins: [{ attribute_id: 2, term_id: 5 }],
                    },
                ],
            },
            "admin.products.inventory": {
                data: [{ variation_id: null, stock_quantity: 7, manage_stock: true, stock_status: "instock" }],
            },
            "admin.products.performance": { data: { days: 30, units: 4, orders: 3, revenue_minor: 80_000_000 } },
        });
        const out = await runOk(
            productGet,
            { product: { sku: "BAG-1" }, include: ["variations", "inventory", "performance", "description"] },
            makeCtx(api),
        );
        expect(out.variations[0]).toMatchObject({
            id: 40,
            price: { toman: 2_600_000 },
            attributes: [{ attribute_id: 2, term_id: 5 }],
        });
        expect(out.inventory[0]).toMatchObject({ variation_id: null, quantity: 7 });
        expect(out.performance).toMatchObject({ units: 4, revenue: { toman: 8_000_000 } });
        expect(out.description).toBe("چرم طبیعی & دست‌دوز");
    });

    it("answers AMBIGUOUS with candidates when a slug matches several products", async () => {
        const api = stubApi({
            "admin.products.index": {
                data: [
                    { id: 1, translations: [{ locale: "fa", name: "الف", slug: "kif" }] },
                    { id: 2, translations: [{ locale: "en", name: "B", slug: "kif" }] },
                    { id: 3, translations: [{ locale: "fa", name: "ج", slug: "kif-2" }] },
                ],
            },
        });
        await expect(
            productGet.handler(productGet.input.parse({ product: { slug: "kif" } }), makeCtx(api)),
        ).rejects.toMatchObject({
            payload: { code: "AMBIGUOUS", candidates: [{ id: 1 }, { id: 2 }] },
        });
    });

    it("maps a missing product to NOT_FOUND", async () => {
        const api = stubApi({
            "admin.products.show": () => {
                throw mapApiError({ status: 404, body: { error: "product_not_found" } }, { access: "read_write" });
            },
        });
        await expect(productGet.handler(productGet.input.parse({ product: 99 }), makeCtx(api))).rejects.toMatchObject({
            payload: { code: "NOT_FOUND" },
        });
    });
});
