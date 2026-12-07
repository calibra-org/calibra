import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { PRODUCT } from "../../testing/catalog";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { merchandisingList } from "./merchandising_list";
import { merchandisingUpsert } from "./merchandising_upsert";
import { reorder } from "./reorder";

const DEAL = {
    id: 5,
    product: { id: 12, name: "کیف چرمی", sku: "BAG-1" },
    variation: null,
    deal_price: 18_000_000,
    regular_price: 25_000_000,
    discount_percent: 28,
    starts_at: "2026-12-07T20:30:00Z",
    ends_at: "2026-12-10T20:29:59Z",
    quantity_cap: 50,
    quantity_sold: 3,
    is_active: true,
    position: 0,
    status: "scheduled",
};

describe("merchandising_list", () => {
    it("pages deals locally with counts and Rial prices", async () => {
        const deals = Array.from({ length: 3 }, (_, index) => ({ ...DEAL, id: index + 1, position: index }));
        const api = stubApi({ "admin.deals.index": { data: deals, meta: { counts: { all: 3, live: 1 } } } });
        const first = await runOk(merchandisingList, { kind: "deal", limit: 2 }, makeCtx(api));
        expect(first.items.map((item: { id: number }) => item.id)).toEqual([1, 2]);
        expect(first.items[0]).toMatchObject({ name: "کیف چرمی", deal_price: { rial: 18_000_000 }, sold: { count: 3, cap: 50 } });
        expect(first.counts).toEqual({ all: 3, live: 1 });
        const second = await runOk(merchandisingList, { kind: "deal", cursor: first.next_cursor }, makeCtx(api));
        expect(second.items.map((item: { id: number }) => item.id)).toEqual([3]);
        expect(second.next_cursor).toBeNull();
    });

    it("lists banner placements, then one placement's banners, read-only", async () => {
        const api = stubApi({
            "admin.bannerPlacements.index": { data: [{ key: "home_hero", banner_count: 2, live_count: 1 }] },
            "admin.banners.index": (request: ApiRequest) => {
                expect(request.query).toEqual({ placement: "home_hero" });
                return {
                    data: [
                        {
                            id: 1,
                            is_active: true,
                            status: "live",
                            position: 0,
                            translations: [{ locale: "fa", title: "حراج زمستانه" }],
                        },
                    ],
                };
            },
        });
        const placements = await runOk(merchandisingList, { kind: "banner" }, makeCtx(api));
        expect(placements.items[0]).toMatchObject({ id: "home_hero", banner_count: 2, live_count: 1 });
        expect(placements.note).toContain("draft_update");
        const banners = await runOk(merchandisingList, { kind: "banner", placement: "home_hero" }, makeCtx(api));
        expect(banners.items[0]).toMatchObject({ id: 1, name: "حراج زمستانه", status: "live" });
    });

    it("refuses a status filter on collections", async () => {
        await expect(
            merchandisingList.handler({ kind: "collection", status: "live" }, makeCtx(stubApi({}))),
        ).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field: "status" },
        });
    });
});

describe("merchandising_upsert", () => {
    it("creates a deal at percent off the regular price, window in UTC", async () => {
        const api = stubApi({
            "admin.products.show": { data: PRODUCT },
            "admin.deals.store": (request: ApiRequest) => {
                expect(request.body).toEqual({
                    product_id: 12,
                    deal_price: 20_000_000,
                    starts_at: "2026-12-07T20:30:00.000Z",
                    ends_at: "2026-12-10T20:29:59.999Z",
                    quantity_cap: 50,
                });
                return { data: { ...DEAL, deal_price: 20_000_000 } };
            },
        });
        const out = await runOk(
            merchandisingUpsert,
            {
                kind: "deal",
                deal: { product: 12, percent_off: 20, window: { from: "1405-09-17", to: "1405-09-19" }, quantity_cap: 50 },
            },
            makeCtx(api),
        );
        expect(out).toMatchObject({ created: true, item: { id: 5, kind: "deal", deal_price: { rial: 20_000_000 } } });
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/marketing/deals");
    });

    it("plans a deal over the discount limit", async () => {
        const api = stubApi({
            "admin.deals.update": () => {
                throw mapApiError(
                    {
                        status: 409,
                        body: { errors: [{ code: "E_AI_BUDGET_EXCEEDED", metric: "price_drift_max_pct", approvable: true }] },
                    },
                    { access: "read_write" },
                );
            },
            "admin.mcp.plans.store": (request: ApiRequest) => {
                expect((request.body as { operations: unknown[] }).operations).toEqual([
                    {
                        route: "admin.deals.update",
                        method: "PATCH",
                        path: "/api/v1/admin/deals/5",
                        body: { deal_price: 5_000_000 },
                    },
                ]);
                return {
                    data: {
                        id: "mpl_d",
                        tier: 3,
                        status: "awaiting_approval",
                        expires_at: "2026-12-08T06:30:00Z",
                        approval_url: "u",
                        rendered: {},
                    },
                };
            },
        });
        const out = await runOk(
            merchandisingUpsert,
            { kind: "deal", id: 5, deal: { deal_price: { amount: 500_000, unit: "toman" } } },
            makeCtx(api),
        );
        expect(out).toMatchObject({ requires_approval: true, plan_id: "mpl_d" });
    });

    it("previews a rule collection without writing, then creates it", async () => {
        const api = stubApi({
            "admin.collections.preview": (request: ApiRequest) => {
                expect(request.body).toEqual({ rules: { category_ids: [4], min_price: 10_000_000, in_stock: true } });
                return { data: { matched: 31, count: 24, products: [PRODUCT] } };
            },
            "admin.collections.store": (request: ApiRequest) => {
                expect(request.body).toEqual({
                    slug: "winter-bags",
                    type: "rule",
                    rules: { category_ids: [4], min_price: 10_000_000, in_stock: true },
                    translations: [{ locale: "fa", title: "کیف‌های زمستانه", description: null }],
                });
                return { data: { id: 8, title: "کیف‌های زمستانه", slug: "winter-bags", is_public: true, product_count: 24 } };
            },
        });
        const rule = { category_ids: [4], min_price: { amount: 1_000_000, unit: "toman" as const }, in_stock: true };
        const preview = await runOk(
            merchandisingUpsert,
            { kind: "collection", collection: { rule, preview: true } },
            makeCtx(api),
        );
        expect(preview.preview).toMatchObject({ matched: 31, count: 24, sample: [{ id: 12, name: "کیف چرمی" }] });
        expect(api.calls.map((call) => call.route)).toEqual(["admin.collections.preview"]);
        const created = await runOk(
            merchandisingUpsert,
            { kind: "collection", collection: { title: "کیف‌های زمستانه", slug: "winter-bags", rule } },
            makeCtx(api),
        );
        expect(created).toMatchObject({ created: true, item: { id: 8, product_count: 24 } });
        expect(created.admin_url).toBe("https://dashboard.raayti.test/volta/marketing/collections/8");
    });

    it("refuses mismatched kind fields and a deal without a window", async () => {
        const api = stubApi({});
        await expect(
            merchandisingUpsert.handler({ kind: "deal", collection: { title: "x" } }, makeCtx(api)),
        ).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field: "collection" },
        });
        await expect(
            merchandisingUpsert.handler(
                { kind: "deal", deal: { product: 12, deal_price: { amount: 1, unit: "rial" } } },
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { field: "deal.window" } });
    });
});

describe("reorder", () => {
    it("sends each kind's full order to its drag-and-drop endpoint", async () => {
        const api = stubApi({
            "admin.categories.reorder": (request: ApiRequest) => {
                expect(request.body).toEqual({ parent_id: null, ids: [3, 1, 2] });
                return { data: [] };
            },
            "admin.taxRates.reorder": (request: ApiRequest) => {
                expect(request).toMatchObject({
                    path: "/api/v1/admin/tax-rates/reorder",
                    body: { tax_class_id: 2, ids: [5, 4] },
                });
                return { data: [] };
            },
            "admin.shippingZoneMethods.reorder": (request: ApiRequest) => {
                expect(request.path).toBe("/api/v1/admin/shipping-zones/7/methods/reorder");
                return { data: [] };
            },
        });
        const out = await runOk(reorder, { kind: "categories", ids: [3, 1, 2] }, makeCtx(api));
        expect(out).toMatchObject({
            kind: "categories",
            ids: [3, 1, 2],
            admin_url: "https://dashboard.raayti.test/volta/products/categories",
        });
        await runOk(reorder, { kind: "tax_rates", parent_id: 2, ids: [5, 4] }, makeCtx(api));
        await runOk(reorder, { kind: "zone_methods", parent_id: 7, ids: [1, 2] }, makeCtx(api));
    });

    it("needs the parent for nested kinds and refuses repeated ids", async () => {
        await expect(reorder.handler({ kind: "attribute_terms", ids: [1] }, makeCtx(stubApi({})))).rejects.toMatchObject({
            payload: { field: "parent_id" },
        });
        await expect(reorder.handler({ kind: "deals", ids: [1, 1] }, makeCtx(stubApi({})))).rejects.toMatchObject({
            payload: { field: "ids" },
        });
    });
});
