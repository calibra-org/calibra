import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { PRODUCT } from "../../testing/catalog";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { productUpdate } from "./product_update";

const budget = () =>
    mapApiError(
        {
            status: 409,
            body: {
                errors: [
                    { code: "E_AI_BUDGET_EXCEEDED", metric: "price_drift_max_pct", limit: 20, attempted: 40, approvable: true },
                ],
            },
        },
        { access: "read_write" },
    );

const PLAN = {
    id: "mpl_abc",
    tier: 3,
    status: "awaiting_approval",
    approval_reason: "over_budget",
    expires_at: "2026-12-08T06:30:00.000Z",
    approval_url: "https://dashboard.raayti.test/volta/ai/approvals/mpl_abc",
    rendered: { count: 1, items: [], rial_delta: -10_000_000 },
};

describe("product_update", () => {
    it("patches with If-Match and answers before / after of the changed fields", async () => {
        const api = stubApi({
            "admin.products.show": { data: PRODUCT },
            "admin.products.patch": (request: ApiRequest) => {
                expect(request.ifMatch).toBe("2026-12-06T10:00:00.000+00:00");
                expect(request.body).toEqual({
                    regular_price: 30_000_000,
                    sale_ends_at: "2026-12-21T20:29:59.999Z",
                    translations: [{ locale: "fa", name: "کیف چرم", slug: "کیف-چرمی", description: "<p>چرم</p>" }],
                });
                return {
                    data: { ...PRODUCT, name: "کیف چرم", regular_price: 30_000_000, sale_ends_at: "2026-12-21T20:29:59.999Z" },
                };
            },
        });
        const out = await runOk(
            productUpdate,
            {
                product: 12,
                changes: { name: "کیف چرم", price: { amount: 3_000_000, unit: "toman" }, sale_window: { to: "1405-09-30" } },
            },
            makeCtx(api),
        );
        expect(out.changed_fields).toEqual(["name", "price", "sale_window"]);
        expect(out.before).toMatchObject({ name: "کیف چرمی", sale_window: { from: "1405-09-10", to: null } });
        expect(out.after).toMatchObject({ name: "کیف چرم", sale_window: { from: "1405-09-10", to: "1405-09-30" } });
        expect(String(out.after.price)).toContain("۳٬۰۰۰٬۰۰۰");
        expect(out.shop).toEqual({ slug: "volta", name: "ولتا" });
    });

    it("maps a concurrent edit to STALE", async () => {
        const api = stubApi({
            "admin.products.show": { data: PRODUCT },
            "admin.products.patch": () => {
                throw mapApiError(
                    { status: 409, body: { errors: [{ code: "product_concurrent_edit" }] } },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            productUpdate.handler(
                productUpdate.input.parse({ product: 12, updated_at: "old", changes: { status: "draft" } }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "STALE" } });
    });

    it("turns an approvable over-budget price change into an over_budget plan", async () => {
        const api = stubApi({
            "admin.products.show": { data: PRODUCT },
            "admin.products.patch": () => {
                throw budget();
            },
            "admin.mcp.plans.store": (request: ApiRequest) => {
                expect(request.operationIndex).toBe(1);
                expect(request.body).toEqual({
                    kind: "over_budget",
                    tool: "product_update",
                    operations: [
                        {
                            route: "admin.products.patch",
                            method: "PATCH",
                            path: "/api/v1/admin/products/12",
                            body: { sale_price: 15_000_000 },
                        },
                    ],
                });
                return { data: PLAN };
            },
        });
        const out = await runOk(
            productUpdate,
            { product: 12, changes: { sale_price: { amount: 1_500_000, unit: "toman" } } },
            makeCtx(api),
        );
        expect(out).toMatchObject({ requires_approval: true, plan_id: "mpl_abc", approval_url: PLAN.approval_url });
        expect(out.__text).toContain("plan_apply");
    });

    it("keeps the refusal when the over-budget change carries fields a plan cannot", async () => {
        const api = stubApi({
            "admin.products.show": { data: PRODUCT },
            "admin.products.patch": () => {
                throw budget();
            },
        });
        await expect(
            productUpdate.handler(
                productUpdate.input.parse({ product: 12, changes: { name: "x", price: { amount: 1, unit: "toman" } } }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "BUDGET_EXCEEDED", approvable: true } });
    });
});
