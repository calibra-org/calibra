import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { productsBulkPreview } from "./products_bulk_preview";

const row = (id: number, price: number | null, extra: Record<string, unknown> = {}) => ({
    id,
    name: `محصول ${id}`,
    status: "publish",
    regular_price: price,
    sale_price: null,
    categories: [{ id: 3, name: "کیف" }],
    tags: [],
    ...extra,
});

const plan = (body: { operations: Array<{ body: { update?: Array<Record<string, unknown>> } }> }, tier = 2) => ({
    data: {
        id: "mpl_bulk",
        tier,
        status: tier === 3 ? "awaiting_approval" : "previewed",
        approval_reason: tier === 3 ? "over_budget" : null,
        expires_at: "2026-12-07T06:45:00.000Z",
        approval_url: tier === 3 ? "https://dashboard.raayti.test/volta/ai/approvals/mpl_bulk" : null,
        rendered: {
            count: body.operations[0]!.body.update?.length ?? 0,
            rial_delta: 2_000_000,
            items: (body.operations[0]!.body.update ?? []).map((item) => ({
                entity_kind: "product",
                entity_id: item.id,
                name: `محصول ${String(item.id)}`,
                before: { regular_price: 10_000_000, effective_price: 10_000_000 },
                after: { regular_price: item.regular_price, effective_price: item.regular_price },
            })),
            skipped: [],
        },
    },
});

describe("products_bulk_preview", () => {
    it("computes percent changes with rounding and proposes one products_bulk plan", async () => {
        const api = stubApi({
            "admin.products.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({ ids: "1,2,3" });
                return { data: [row(1, 10_000_000), row(2, 12_345_000), row(3, null)], meta: { total: 3 } };
            },
            "admin.mcp.plans.store": (request: ApiRequest) => {
                const body = request.body as Parameters<typeof plan>[0] & { kind: string };
                expect(body.kind).toBe("products_bulk");
                expect(body.operations).toEqual([
                    {
                        route: "admin.products.batch",
                        method: "POST",
                        path: "/api/v1/admin/products/batch",
                        body: {
                            update: [
                                { id: 1, regular_price: 11_000_000, category_ids: [3, 8] },
                                { id: 2, regular_price: 13_580_000, category_ids: [3, 8] },
                            ],
                        },
                    },
                ]);
                return plan(body);
            },
        });
        const out = await runOk(
            productsBulkPreview,
            {
                selector: { ids: [1, 2, 3] },
                changes: { price: { adjust_percent: 10, round_to: { amount: 1_000, unit: "toman" } }, category_ids_add: [8] },
            },
            makeCtx(api),
        );
        expect(out).toMatchObject({ plan_id: "mpl_bulk", tier: 2, requires_approval: false });
        expect(out.rendered.count).toBe(2);
        expect(out.rendered.skipped).toEqual([{ id: 3, kind: "product", reason: "no_price" }]);
        expect(out.rendered.sample[0].after.regular_price).toMatchObject({ rial: 11_000_000, toman: 1_100_000 });
        expect(out.rendered.totals).toMatchObject({ rial_delta: 2_000_000, max_increase_pct: 35.8 });
        expect(out.expires_at.jalali).toBe("1405-09-16");
    });

    it("pages a filter selector and reports a tier-3 plan's approval link", async () => {
        const api = stubApi({
            "admin.products.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({ "filter[]": ["status:in:draft"], category: 5 });
                return request.query!.page === 1
                    ? { data: [row(1, 10_000_000)], meta: { total: 2, lastPage: 2, page: 1 } }
                    : { data: [row(2, 10_000_000)], meta: { total: 2, lastPage: 2, page: 2 } };
            },
            "admin.mcp.plans.store": (request: ApiRequest) => plan(request.body as Parameters<typeof plan>[0], 3),
        });
        const out = await runOk(
            productsBulkPreview,
            {
                selector: { filter: { status: ["draft"], category_id: 5 } },
                changes: { price: { set: { amount: 1_200_000, unit: "toman" } } },
            },
            makeCtx(api),
        );
        expect(api.calls.filter((call) => call.route === "admin.products.index")).toHaveLength(2);
        expect(out).toMatchObject({
            requires_approval: true,
            approval_url: "https://dashboard.raayti.test/volta/ai/approvals/mpl_bulk",
        });
    });

    it("trashes on its own, never with other changes", async () => {
        await expect(
            productsBulkPreview.handler(
                productsBulkPreview.input.parse({ selector: { ids: [1] }, changes: { trash: true, status: "draft" } }),
                makeCtx(stubApi({})),
            ),
        ).rejects.toMatchObject({ payload: { code: "INVALID_INPUT", field: "changes.trash" } });
    });

    it("maps a refused plan (a hard ceiling) to BUDGET_EXCEEDED", async () => {
        const api = stubApi({
            "admin.products.index": { data: [row(1, 10_000_000)], meta: { total: 1 } },
            "admin.mcp.plans.store": () => {
                throw mapApiError(
                    {
                        status: 409,
                        body: { errors: [{ code: "E_AI_BUDGET_EXCEEDED", metric: "bulk_items_per_day", approvable: false }] },
                    },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            productsBulkPreview.handler(
                productsBulkPreview.input.parse({ selector: { ids: [1] }, changes: { status: "draft" } }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "BUDGET_EXCEEDED", field: "bulk_items_per_day" } });
    });

    it("refuses a price change without a unit", () => {
        expect(
            productsBulkPreview.input.safeParse({ selector: { ids: [1] }, changes: { price: { set: { amount: 5 } } } }).success,
        ).toBe(false);
    });
});
