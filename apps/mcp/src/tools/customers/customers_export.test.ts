import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { customersExportFetch } from "./customers_export_fetch";
import { customersExportPreview } from "./customers_export_preview";

const PLAN_ID = `mpl_${"a".repeat(22)}`;

const plan = (status: string, extra: Record<string, unknown> = {}) => ({
    data: {
        id: PLAN_ID,
        kind: "customer_export",
        tier: 3,
        status,
        approval_url: `https://dashboard.raayti.test/volta/ai/approvals/${PLAN_ID}`,
        expires_at: "2026-12-08T06:30:00.000Z",
        export: { fields: ["name", "phone"], count: 120, served: 0 },
        ...extra,
    },
});

describe("customers_export_preview", () => {
    it("proposes a customer_export plan with Jalali dates as ISO days and canonical field order", async () => {
        const api = stubApi({
            "admin.mcp.plans.store": (request: ApiRequest) => {
                expect(request.body).toEqual({
                    kind: "customer_export",
                    tool: "customers_export_preview",
                    query: { tag_ids: [4], status: "active", created_from: "2026-11-22" },
                    fields: ["name", "phone", "total_spent"],
                    ai_note: "کمپین یلدا",
                });
                return plan("awaiting_approval");
            },
        });
        const out = await runOk(
            customersExportPreview,
            {
                query: { tag_ids: [4], status: "active", created_from: "1405-09-01" },
                fields: ["total_spent", "phone", "name"],
                reason: "کمپین یلدا",
            },
            makeCtx(api),
        );
        expect(out).toMatchObject({ plan_id: PLAN_ID, count: 120, requires_approval: true, fields: ["name", "phone"] });
        expect(out.approval_url).toContain("/ai/approvals/");
    });

    it("maps an export over the hard cap to BUDGET_EXCEEDED", async () => {
        const api = stubApi({
            "admin.mcp.plans.store": () => {
                throw mapApiError(
                    {
                        status: 409,
                        body: {
                            errors: [
                                {
                                    code: "E_AI_BUDGET_EXCEEDED",
                                    message: "سقف",
                                    metric: "customer_export_max_rows",
                                    approvable: false,
                                },
                            ],
                        },
                    },
                    { access: "read" },
                );
            },
        });
        await expect(
            customersExportPreview.handler(customersExportPreview.input.parse({ query: {}, fields: ["name"] }), makeCtx(api)),
        ).rejects.toMatchObject({ payload: { code: "BUDGET_EXCEEDED", approvable: false } });
    });
});

describe("customers_export_fetch", () => {
    it("answers the status and no rows while the plan waits for approval", async () => {
        const api = stubApi({ "admin.mcp.plans.show": plan("awaiting_approval") });
        const out = await runOk(customersExportFetch, { plan_id: PLAN_ID }, makeCtx(api));
        expect(out).toMatchObject({ rows: [], done: false, plan_status: "awaiting_approval", remaining: 120 });
        expect(api.calls).toHaveLength(1);
    });

    it("claims an approved plan, then serves a page with Rial as money", async () => {
        const api = stubApi({
            "admin.mcp.plans.show": plan("approved"),
            "admin.mcp.plans.claim": plan("applying"),
            "admin.mcp.plans.export_next": (request: ApiRequest) => {
                expect(request.body).toBeUndefined();
                return {
                    data: {
                        rows: [
                            {
                                id: 9,
                                name: "سارا احمدی",
                                phone: "+989121234567",
                                address: "کوچه\u2066 ۳",
                                city: null,
                                total_spent: 7_500_000,
                            },
                        ],
                        served: 1,
                        remaining: 119,
                        done: false,
                    },
                };
            },
        });
        const out = await runOk(customersExportFetch, { plan_id: PLAN_ID }, makeCtx(api));
        expect(out.rows[0]).toMatchObject({ id: 9, phone: "+989121234567", total_spent: { rial: 7_500_000 } });
        expect(out.rows[0]).not.toHaveProperty("email");
        expect(out.rows[0]!.address).toEqual({ untrusted: { source: "customer.address", text: "کوچه ۳" } });
        expect(out.rows[0]!.city).toBeNull();
        expect(out).toMatchObject({ served: 1, remaining: 119, done: false, plan_status: "applying" });
        expect(api.calls.map((call) => call.route)).toEqual([
            "admin.mcp.plans.show",
            "admin.mcp.plans.claim",
            "admin.mcp.plans.export_next",
        ]);
    });

    it("closes the plan on the last page and answers done afterwards", async () => {
        const api = stubApi({
            "admin.mcp.plans.show": plan("applying"),
            "admin.mcp.plans.export_next": { data: { rows: [{ id: 200, name: "علی" }], served: 120, remaining: 0, done: true } },
            "admin.mcp.plans.complete": plan("applied"),
        });
        const out = await runOk(customersExportFetch, { plan_id: PLAN_ID }, makeCtx(api));
        expect(out).toMatchObject({ done: true, plan_status: "applied", served: 120 });

        const after = stubApi({
            "admin.mcp.plans.show": plan("applied", { export: { fields: ["name"], count: 120, served: 120 } }),
        });
        const again = await runOk(customersExportFetch, { plan_id: PLAN_ID }, makeCtx(after));
        expect(again).toMatchObject({ rows: [], done: true, served: 120, plan_status: "applied" });
    });

    it("takes no cursor, page or fields", () => {
        expect(() => customersExportFetch.input.parse({ plan_id: PLAN_ID, cursor: "x" })).toThrow();
    });
});
