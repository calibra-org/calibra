import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { couponUpsert } from "./coupon_upsert";
import { couponsSearch } from "./coupons_search";

const COUPON = {
    id: 9,
    code: "YALDA",
    discount_type: "percent",
    amount_percent: 20,
    amount_minor: null,
    minimum_amount: 5_000_000,
    usage_limit_global: 100,
    usage_limit_per_user: 1,
    redemptions_count: 4,
    starts_at: "2026-12-01T00:00:00Z",
    expires_at: "2026-12-21T20:30:00Z",
    status: "active",
    deleted_at: null,
    description_fa: "شب یلدا",
};

const PLAN = {
    id: "mpl_c",
    tier: 3,
    status: "awaiting_approval",
    expires_at: "2026-12-08T06:30:00Z",
    approval_url: "https://dashboard.raayti.test/volta/ai/approvals/mpl_c",
    rendered: {},
};

describe("coupons_search", () => {
    it("lists coupons with amounts, usage, window and a derived status", async () => {
        const api = stubApi({
            "admin.coupons.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({ q: "یلدا", tab: "active", page: 1, limit: 20 });
                return {
                    data: [COUPON, { ...COUPON, id: 10, code: "OLD", expires_at: "2026-01-01T00:00:00Z" }],
                    meta: { total: 2, lastPage: 1 },
                };
            },
        });
        const out = await runOk(couponsSearch, { query: "یلدا", status: "active" }, makeCtx(api));
        expect(out.items[0]).toMatchObject({
            id: 9,
            code: "YALDA",
            percent: 20,
            amount: null,
            min_spend: { rial: 5_000_000, toman: 500_000 },
            usage: { used: 4, limit: 100, per_customer: 1 },
            status: "active",
            admin_url: "https://dashboard.raayti.test/volta/coupons/9",
        });
        expect(out.items[0].window.to.jalali).toBe("1405-10-01");
        expect(out.items[1].status).toBe("expired");
        expect(out.next_cursor).toBeNull();
    });

    it("checks an exact code and finds the coupon", async () => {
        const api = stubApi({
            "admin.coupons.codeCheck": (request: ApiRequest) => {
                expect(request.query).toEqual({ code: "YALDA" });
                return { data: { available: false, suggestion: "YALDA-2" } };
            },
            "admin.coupons.index": { data: [COUPON], meta: { total: 1 } },
        });
        const out = await runOk(couponsSearch, { code: "yalda" }, makeCtx(api));
        expect(out).toMatchObject({ exists: true, suggestion: "YALDA-2", coupon: { id: 9 } });
        const free = stubApi({ "admin.coupons.codeCheck": { data: { available: true, suggestion: null } } });
        expect(await runOk(couponsSearch, { code: "NEW1" }, makeCtx(free))).toMatchObject({ exists: false, coupon: null });
    });

    it("lists redemptions with the buyer's name only", async () => {
        const api = stubApi({
            "admin.coupons.redemptions": {
                data: [
                    {
                        order_id: 7,
                        order_number: "1007",
                        customer_id: 3,
                        customer_name: "علی رضایی",
                        discount_minor: 200_000,
                        order_total_minor: 1_000_000,
                        redeemed_at: "2026-12-05T10:00:00Z",
                    },
                ],
                meta: { total: 1, lastPage: 1 },
            },
        });
        const out = await runOk(couponsSearch, { redemptions_of: 9 }, makeCtx(api));
        expect(out.redemptions[0]).toMatchObject({
            order: { id: 7, number: "1007" },
            customer: { id: 3, name: "علی رضایی" },
            discount: { rial: 200_000 },
        });
        expect(JSON.stringify(out)).not.toContain("email");
    });
});

describe("coupon_upsert", () => {
    it("creates a percent coupon with the window in UTC and tests a cart", async () => {
        const api = stubApi({
            "admin.coupons.store": (request: ApiRequest) => {
                expect(request.body).toEqual({
                    code: "YALDA",
                    discount_type: "percent",
                    amount_percent: 20,
                    minimum_amount: 5_000_000,
                    starts_at: "2026-11-30T20:30:00.000Z",
                    expires_at: "2026-12-21T20:29:59.999Z",
                    product_constraints: [{ product_id: 12, mode: "include" }],
                    translations: [{ locale: "fa", description: "شب یلدا" }],
                });
                return { data: COUPON };
            },
            "admin.coupons.test": (request: ApiRequest) => {
                expect(request).toMatchObject({ path: "/api/v1/admin/coupons/9/test", operationIndex: 1 });
                expect(request.body).toEqual({ line_items: [{ product_id: 12, quantity: 2 }] });
                return { data: { eligible: true, calculation: { items_subtotal_minor: 10_000_000, discount_minor: 2_000_000 } } };
            },
        });
        const out = await runOk(
            couponUpsert,
            {
                code: "yalda",
                type: "percent",
                percent: 20,
                min_spend: { amount: 500_000, unit: "toman" },
                window: { from: "1405-09-10", to: "1405-09-30" },
                product_ids: [12],
                description: "شب یلدا",
                dry_run_cart: { lines: [{ product_id: 12, qty: 2 }] },
            },
            makeCtx(api),
        );
        expect(out).toMatchObject({ created: true, coupon: { id: 9 }, test: { applies: true, discount: { rial: 2_000_000 } } });
        expect(out.shop).toEqual({ slug: "volta", name: "ولتا" });
    });

    it("refuses a create without a code or the amount its type needs", async () => {
        const api = stubApi({});
        await expect(couponUpsert.handler({ type: "percent", percent: 10 }, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field: "code" },
        });
        await expect(couponUpsert.handler({ code: "X1", type: "fixed_cart" }, makeCtx(api))).rejects.toMatchObject({
            payload: { field: "amount" },
        });
        await expect(couponUpsert.handler({ id: 9, amount: { amount: 10.5, unit: "rial" } }, makeCtx(api))).rejects.toMatchObject(
            { payload: { code: "INVALID_MONEY" } },
        );
    });

    it("turns an approvable over-budget change into an over_budget plan with the same PATCH", async () => {
        const api = stubApi({
            "admin.coupons.patch": () => {
                throw mapApiError(
                    {
                        status: 409,
                        body: { errors: [{ code: "E_AI_BUDGET_EXCEEDED", metric: "coupon_max_percent", approvable: true }] },
                    },
                    { access: "read_write" },
                );
            },
            "admin.mcp.plans.store": (request: ApiRequest) => {
                expect(request.body).toEqual({
                    kind: "over_budget",
                    tool: "coupon_upsert",
                    operations: [
                        {
                            route: "admin.coupons.patch",
                            method: "PATCH",
                            path: "/api/v1/admin/coupons/9",
                            body: { amount_percent: 60 },
                        },
                    ],
                });
                return { data: PLAN };
            },
        });
        const out = await runOk(couponUpsert, { id: 9, percent: 60 }, makeCtx(api));
        expect(out).toMatchObject({ requires_approval: true, plan_id: "mpl_c", approval_url: PLAN.approval_url, created: false });
        expect(out.__text).toContain("plan_apply");
    });
});
