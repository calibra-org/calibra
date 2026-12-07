import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { PRODUCT } from "../../testing/catalog";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { productTrash } from "./product_trash";

describe("product_trash", () => {
    it("trashes softly (no force) and restores", async () => {
        const api = stubApi({
            "admin.products.show": { data: PRODUCT },
            "admin.products.destroy": (request: ApiRequest) => {
                expect(request).toMatchObject({ method: "DELETE", path: "/api/v1/admin/products/12" });
                expect(request.query).toBeUndefined();
                return null;
            },
            "admin.products.restore": { data: { ...PRODUCT, status: "draft" } },
        });
        const trashed = await runOk(productTrash, { product: 12, action: "trash" }, makeCtx(api));
        expect(trashed).toMatchObject({ product: { id: 12, name: "کیف چرمی" }, trashed: true });
        const restored = await runOk(productTrash, { product: 12, action: "restore" }, makeCtx(api));
        expect(restored).toMatchObject({ product: { status: "draft" }, trashed: false });
    });

    it("plans a trash over the daily limit", async () => {
        const api = stubApi({
            "admin.products.show": { data: PRODUCT },
            "admin.products.destroy": () => {
                throw mapApiError(
                    {
                        status: 409,
                        body: { errors: [{ code: "E_AI_BUDGET_EXCEEDED", metric: "trash_per_day", approvable: true }] },
                    },
                    { access: "read_write" },
                );
            },
            "admin.mcp.plans.store": (request: ApiRequest) => {
                expect((request.body as { operations: unknown[] }).operations).toEqual([
                    { route: "admin.products.destroy", method: "DELETE", path: "/api/v1/admin/products/12", body: null },
                ]);
                return {
                    data: {
                        id: "mpl_t",
                        tier: 3,
                        status: "awaiting_approval",
                        expires_at: "2026-12-08T06:30:00Z",
                        approval_url: "u",
                        rendered: {},
                    },
                };
            },
        });
        const out = await runOk(productTrash, { product: 12, action: "trash" }, makeCtx(api));
        expect(out).toMatchObject({ trashed: false, requires_approval: true, plan_id: "mpl_t" });
    });

    it("maps a hard budget ceiling to BUDGET_EXCEEDED", async () => {
        const api = stubApi({
            "admin.products.show": { data: PRODUCT },
            "admin.products.destroy": () => {
                throw mapApiError(
                    {
                        status: 409,
                        body: { errors: [{ code: "E_AI_BUDGET_EXCEEDED", metric: "trash_per_day", approvable: false }] },
                    },
                    { access: "read_write" },
                );
            },
        });
        await expect(productTrash.handler({ product: 12, action: "trash" }, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "BUDGET_EXCEEDED", approvable: false },
        });
    });
});
