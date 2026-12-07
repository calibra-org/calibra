import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { variationsUpsert } from "./variations_upsert";

const PLAN = {
    id: "mpl_var",
    tier: 2,
    status: "previewed",
    approval_reason: null,
    expires_at: "2026-12-07T06:45:00.000Z",
    approval_url: null,
    rendered: {
        count: 21,
        items: [{ entity_kind: "variation", entity_id: 0, name: "تی‌شرت", before: {}, after: { regular_price: 1_000_000 } }],
        skipped: [],
    },
};

describe("variations_upsert", () => {
    it("applies a small batch directly with attribute pins and Rial prices", async () => {
        const api = stubApi({
            "admin.variations.batch": (request: ApiRequest) => {
                expect(request.path).toBe("/api/v1/admin/products/12/variations/batch");
                expect(request.body).toEqual({
                    create: [{ attribute_pins: [{ attribute_id: 2, term_id: 5 }], regular_price: 1_000_000, sku: "T-R" }],
                    update: [
                        { id: 40, sale_price: null },
                        { id: 41, regular_price: 900_000 },
                    ],
                });
                return { data: { created: [50], updated: [40], deleted: [] } };
            },
        });
        const out = await runOk(
            variationsUpsert,
            {
                product: 12,
                create: [{ attributes: { "2": 5 }, price: { amount: 100_000, unit: "toman" }, sku: "T-R" }],
                update: [
                    { variation_id: 40, sale_price: null },
                    { variation_id: 41, price: { amount: 900_000, unit: "rial" } },
                ],
            },
            makeCtx(api),
        );
        expect(out).toMatchObject({ created: [50], updated: [40], errors: [{ variation_id: 41, error: "not_found" }] });
    });

    it("turns more than 20 items into a variations_bulk plan", async () => {
        const api = stubApi({
            "admin.mcp.plans.store": (request: ApiRequest) => {
                const body = request.body as { kind: string; operations: Array<{ route: string; body: { create: unknown[] } }> };
                expect(body.kind).toBe("variations_bulk");
                expect(body.operations).toHaveLength(1);
                expect(body.operations[0]!.body.create).toHaveLength(21);
                return { data: PLAN };
            },
        });
        const create = Array.from({ length: 21 }, (_, index) => ({
            attributes: { "2": index + 1 },
            price: { amount: 100_000, unit: "toman" },
        }));
        const out = await runOk(variationsUpsert, { product: 12, create }, makeCtx(api));
        expect(out).toMatchObject({ plan_id: "mpl_var", requires_approval: false, plan: { count: 21 } });
        expect(out.plan.sample[0].after.regular_price).toMatchObject({ toman: 100_000 });
    });

    it("maps a non-variable parent to INVALID_INPUT", async () => {
        const api = stubApi({
            "admin.variations.batch": () => {
                throw mapApiError({ status: 422, body: { error: "parent_product_not_variable" } }, { access: "read_write" });
            },
        });
        await expect(
            variationsUpsert.handler(
                variationsUpsert.input.parse({ product: 12, update: [{ variation_id: 1, status: "active" }] }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "INVALID_INPUT" } });
    });
});
