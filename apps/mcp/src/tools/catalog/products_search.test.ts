import { describe, expect, it } from "vitest";

import { ToolError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { productsSearch } from "./products_search";

const row = (id: number, extra: Record<string, unknown> = {}) => ({
    id,
    name: `محصول ${id}`,
    sku: `SKU-${id}`,
    status: "publish",
    regular_price: 15_000_000,
    sale_price: null,
    stock_status: "instock",
    inventory: { total: 4, locations: [{ manage_stock: true }] },
    categories: [{ name: "کیف" }],
    updated_at: "2026-12-06T10:00:00.000Z",
    ...extra,
});

describe("products_search", () => {
    it("maps filters to the product list params with money in Rial", async () => {
        const api = stubApi({ "admin.products.index": { data: [row(1)], meta: { total: 41, lastPage: 3, page: 1, limit: 20 } } });
        const out = await runOk(
            productsSearch,
            {
                status: ["publish", "draft"],
                category_id: 5,
                price_min: { amount: 100_000, unit: "toman" },
                price_max: { amount: 5_000_000, unit: "rial" },
                low_stock: true,
                sort: "price_asc",
            },
            makeCtx(api),
        );
        expect(api.calls[0]!.query).toMatchObject({
            "filter[]": ["status:in:publish,draft", "regular_price:gte:1000000", "regular_price:lte:5000000"],
            category: 5,
            stock_level: "low",
            "sort[]": ["regular_price:asc"],
            page: 1,
            limit: 20,
        });
        expect(out.total).toBe(41);
        expect(out.next_cursor).not.toBeNull();
        expect(out.items[0]).toMatchObject({
            id: 1,
            price: { rial: 15_000_000, toman: 1_500_000 },
            stock: { status: "instock", quantity: 4 },
            categories: ["کیف"],
            admin_url: "https://dashboard.raayti.test/volta/products/1",
        });
    });

    it("follows next_cursor with the same filters and refuses it for other filters", async () => {
        const api = stubApi({ "admin.products.index": { data: [row(1)], meta: { total: 41, lastPage: 3 } } });
        const first = await runOk(productsSearch, { status: ["publish"], limit: 10 }, makeCtx(api));
        await runOk(productsSearch, { status: ["publish"], cursor: first.next_cursor }, makeCtx(api));
        expect(api.calls[1]!.query).toMatchObject({ page: 2, limit: 10 });
        await expect(
            productsSearch.handler(productsSearch.input.parse({ status: ["draft"], cursor: first.next_cursor }), makeCtx(api)),
        ).rejects.toThrow(ToolError);
    });

    it("ranks a text query through the picker and keeps its order", async () => {
        const api = stubApi({
            "admin.products.picker": { data: [{ id: 3 }, { id: 1 }], meta: { total: 2, lastPage: 1 } },
            "admin.products.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({ ids: "3,1" });
                return { data: [row(1), row(3)], meta: { total: 2 } };
            },
        });
        const out = await runOk(productsSearch, { query: "كيف", limit: 80 }, makeCtx(api));
        expect(api.calls[0]!.query).toMatchObject({ q: "كيف", limit: 50 });
        expect(out.items.map((item: { id: number }) => item.id)).toEqual([3, 1]);
    });

    it("skips the list call when the picker finds nothing", async () => {
        const api = stubApi({ "admin.products.picker": { data: [], meta: { total: 0 } } });
        const out = await runOk(productsSearch, { query: "ناموجود" }, makeCtx(api));
        expect(out.items).toEqual([]);
        expect(api.calls).toHaveLength(1);
        expect(out.__text).toBe("No products match.");
    });

    it("hides the quantity of untracked stock and shows an active sale price", async () => {
        const api = stubApi({
            "admin.products.index": {
                data: [row(2, { inventory: { total: 0, locations: [{ manage_stock: false }] }, sale_price: 12_000_000 })],
            },
        });
        const out = await runOk(productsSearch, {}, makeCtx(api));
        expect(out.items[0].stock).toEqual({ status: "instock" });
        expect(out.items[0].sale_price.rial).toBe(12_000_000);
    });

    it("cuts a long page to the response budget with a hint", async () => {
        const rows = Array.from({ length: 100 }, (_, index) =>
            row(index + 1, { name: "ن".repeat(190), categories: Array.from({ length: 10 }, () => ({ name: "د".repeat(30) })) }),
        );
        const api = stubApi({ "admin.products.index": { data: rows, meta: { total: 100 } } });
        const out = await runOk(productsSearch, { limit: 100 }, makeCtx(api));
        expect(out.truncated).toBe(true);
        expect(out.hint).toBeDefined();
        expect(out.items.length).toBeLessThan(100);
    });

    it("refuses money without a unit", () => {
        expect(productsSearch.input.safeParse({ price_min: { amount: 10 } }).success).toBe(false);
    });
});
