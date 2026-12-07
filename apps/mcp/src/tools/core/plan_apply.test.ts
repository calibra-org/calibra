import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { applyOperations, planAdminPage, skippedIds, splitTarget, type PlanWire } from "../../plans/apply";
import { makeCtx, makeGrant, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { jobsGet } from "./jobs_get";
import { planApply } from "./plan_apply";

const ID = "mpl_AAAAAAAAAAAAAAAAAAAAAA";
const BATCH = "/api/v1/admin/products/batch";

function plan(overrides: Record<string, unknown> = {}) {
    return {
        id: ID,
        kind: "products_bulk",
        tool: "products_bulk_preview",
        tier: 2,
        status: "previewed",
        approval_reason: null,
        approval_url: null,
        expires_at: "2026-12-07T06:45:00Z",
        rendered: {},
        operations: [
            {
                idx: 0,
                route: "admin.products.batch",
                item_count: 2,
                method: "POST",
                path: BATCH,
                body: {
                    update: [
                        { id: 1, regular_price: 10 },
                        { id: 2, regular_price: 20 },
                    ],
                },
                consumed: false,
            },
            {
                idx: 1,
                route: "admin.products.batch",
                item_count: 1,
                method: "POST",
                path: BATCH,
                body: { update: [{ id: 3, status: "draft" }] },
                consumed: false,
            },
        ],
        result: null,
        ...overrides,
    };
}

describe("plan_apply", () => {
    it("claims, replays every operation with the plan headers, completes and reports skipped ids", async () => {
        const replayed: ApiRequest[] = [];
        const api = stubApi({
            "admin.mcp.plans.show": { data: plan() },
            "admin.mcp.plans.claim": { data: plan({ status: "applying" }) },
            "admin.products.batch": (request: ApiRequest) => {
                replayed.push(request);
                return request.plan?.op === 0 ? { data: { updated: [1], deleted: [] } } : { data: { updated: [3], deleted: [] } };
            },
            "admin.mcp.plans.complete": {
                data: plan({ status: "applied", result: { applied: 3, skipped: [], failed: [] } }),
            },
        });
        const progress: number[] = [];
        const ctx = makeCtx(api);
        ctx.progress = async (done) => {
            progress.push(done);
        };
        const out = await runOk(planApply, { plan_id: ID }, ctx);
        expect(replayed.map((request) => [request.plan, request.operationIndex, request.path, request.body])).toEqual([
            [
                { publicId: ID, op: 0 },
                0,
                BATCH,
                {
                    update: [
                        { id: 1, regular_price: 10 },
                        { id: 2, regular_price: 20 },
                    ],
                },
            ],
            [{ publicId: ID, op: 1 }, 1, BATCH, { update: [{ id: 3, status: "draft" }] }],
        ]);
        expect(out).toMatchObject({ status: "applied", applied: 3, skipped: [{ id: 2, reason: "not_found" }], failed: [] });
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/products");
        expect(progress[0]).toBe(0);
        expect(progress.at(-1)).toBe(2);
        expect(out.__text).toContain("applied");
    });

    it("returns the approval link of a plan still waiting and applies nothing", async () => {
        const api = stubApi({
            "admin.mcp.plans.show": { data: plan({ tier: 3, status: "awaiting_approval", approval_url: "https://dashboard/x" }) },
        });
        const out = await runOk(planApply, { plan_id: ID }, makeCtx(api));
        expect(out).toMatchObject({ status: "awaiting_approval", applied: 0, approval_url: "https://dashboard/x" });
        expect(api.calls.map((call) => call.route)).toEqual(["admin.mcp.plans.show"]);
    });

    it("resumes an applying plan from its first unconsumed operation, without claiming again", async () => {
        const operations = plan().operations;
        const api = stubApi({
            "admin.mcp.plans.show": {
                data: plan({ status: "applying", operations: [{ ...operations[0], consumed: true }, operations[1]] }),
            },
            "admin.products.batch": { data: { updated: [3] } },
            "admin.mcp.plans.complete": { data: plan({ status: "applied", result: { applied: 3, skipped: [], failed: [] } }) },
        });
        await runOk(planApply, { plan_id: ID }, makeCtx(api));
        expect(api.calls.map((call) => call.route)).toEqual([
            "admin.mcp.plans.show",
            "admin.products.batch",
            "admin.mcp.plans.complete",
        ]);
        expect(api.calls[1]!.plan).toEqual({ publicId: ID, op: 1 });
    });

    it("tells the model a rate-limited operation paused, not failed", async () => {
        const api = stubApi({
            "admin.mcp.plans.show": { data: plan({ status: "applying" }) },
            "admin.products.batch": () => {
                throw mapApiError({ status: 429, body: {}, retryAfter: 20 }, { access: "read_write" });
            },
        });
        const out = await runOk(planApply, { plan_id: ID }, makeCtx(api));
        expect(out).toMatchObject({ status: "applying", remaining: 2, failed: [], paused: { idx: 0, error: "RATE_LIMITED" } });
        expect(out.__text).toContain("wait 20s");
        expect(out.__text).toContain("Call plan_apply again");
    });

    it("refuses expired and export plans", async () => {
        const expired = stubApi({ "admin.mcp.plans.show": { data: plan({ status: "expired" }) } });
        await expect(planApply.handler({ plan_id: ID }, makeCtx(expired))).rejects.toMatchObject({
            payload: { code: "PLAN_INVALID" },
        });
        const exported = stubApi({ "admin.mcp.plans.show": { data: plan({ kind: "customer_export" }) } });
        await expect(planApply.handler({ plan_id: ID }, makeCtx(exported))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", fix: "Read it with customers_export_fetch." },
        });
    });

    it("answers a settled plan's result without writing", async () => {
        const api = stubApi({
            "admin.mcp.plans.show": { data: plan({ status: "applied", result: { applied: 2, skipped: [], failed: [] } }) },
        });
        const out = await runOk(planApply, { plan_id: ID }, makeCtx(api));
        expect(out).toMatchObject({ status: "applied", applied: 2 });
        expect(api.calls).toHaveLength(1);
    });

    it("lists every route a write plan kind may hold", () => {
        for (const route of [
            "admin.products.batch",
            "admin.coupons.store",
            "admin.shippingCalendar.update",
            "admin.reviews.reply.destroy",
        ]) {
            expect(planApply.apiRoutes).toContain(route);
        }
    });
});

describe("the apply engine", () => {
    const wire = (overrides: Partial<PlanWire> = {}): PlanWire => ({
        ...(plan({ status: "applying" }) as unknown as PlanWire),
        ...overrides,
    });

    it("stops at the slice, leaving the plan applying, and records refused operations", async () => {
        let clock = 0;
        const api = stubApi({
            "admin.products.batch": () => {
                clock += 50_000;
                throw mapApiError(
                    { status: 422, body: { errors: [{ code: "E_VALIDATION", field: "update.0.id" }] } },
                    { access: "read_write" },
                );
            },
        });
        const outcome = await applyOperations(makeCtx(api), wire(), { startedAt: 0, now: () => clock });
        expect(outcome).toMatchObject({ ranOps: 0, remaining: 1, failed: [{ idx: 0, error: "INVALID_INPUT" }] });
        expect(api.calls.map((call) => call.route)).toEqual(["admin.products.batch"]);
    });

    it("stops on a plan refusal and completes", async () => {
        const api = stubApi({
            "admin.products.batch": () => {
                throw mapApiError({ status: 410, body: { errors: [{ code: "E_MCP_PLAN_EXPIRED" }] } }, { access: "read_write" });
            },
            "admin.mcp.plans.complete": { data: plan({ status: "failed", result: { applied: 0, skipped: [], failed: [] } }) },
        });
        const outcome = await applyOperations(makeCtx(api), wire(), { startedAt: Date.now() });
        expect(outcome.remaining).toBe(0);
        expect(outcome.plan.status).toBe("failed");
        expect(api.calls.map((call) => call.route)).toEqual(["admin.products.batch", "admin.mcp.plans.complete"]);
    });

    const refuse = (status: number, code: string) => () => {
        throw mapApiError({ status, body: { errors: [{ code }] }, retryAfter: 30 }, { access: "read_write" });
    };

    it("pauses on a rate limit without completing, so the next call replays the operation", async () => {
        const api = stubApi({ "admin.products.batch": refuse(429, "E_TOO_MANY_REQUESTS") });
        const outcome = await applyOperations(makeCtx(api), wire(), { startedAt: Date.now() });
        expect(outcome).toMatchObject({ ranOps: 0, remaining: 2, failed: [], paused: { idx: 0, error: "RATE_LIMITED" } });
        expect(outcome.plan.status).toBe("applying");
        expect(api.calls.map((call) => call.route)).toEqual(["admin.products.batch"]);
    });

    it("pauses on a Raayti error after earlier operations ran, leaving the rest for the next call", async () => {
        const api = stubApi({
            "admin.products.batch": (request: ApiRequest) => {
                if (request.plan?.op === 1) refuse(500, "E_INTERNAL")();
                return { data: { updated: [1, 2] } };
            },
        });
        const outcome = await applyOperations(makeCtx(api), wire(), { startedAt: Date.now() });
        expect(outcome).toMatchObject({ ranOps: 1, remaining: 1, failed: [], paused: { idx: 1, error: "UPSTREAM_ERROR" } });
        expect(api.calls.map((call) => call.route)).not.toContain("admin.mcp.plans.complete");
    });

    it("counts an operation another call consumed as done and goes on", async () => {
        const api = stubApi({
            "admin.products.batch": (request: ApiRequest) => {
                if (request.plan?.op === 0) refuse(409, "E_MCP_PLAN_OP_USED")();
                return { data: { updated: [3] } };
            },
            "admin.mcp.plans.complete": { data: plan({ status: "applied", result: { applied: 3, skipped: [], failed: [] } }) },
        });
        const outcome = await applyOperations(makeCtx(api), wire(), { startedAt: Date.now() });
        expect(outcome).toMatchObject({ ranOps: 1, remaining: 0, failed: [] });
        expect(outcome.plan.status).toBe("applied");
        expect(api.calls.map((call) => [call.route, call.plan?.op])).toEqual([
            ["admin.products.batch", 0],
            ["admin.products.batch", 1],
            ["admin.mcp.plans.complete", undefined],
        ]);
    });

    it("reads, never completes, a plan another call settled while this one ran", async () => {
        const settledPlan = plan({
            status: "partially_applied",
            result: { applied: 2, skipped: [], failed: [{ idx: 1, error: "x" }] },
        });
        const api = stubApi({
            "admin.products.batch": refuse(409, "E_MCP_PLAN_STATE"),
            "admin.mcp.plans.show": { data: settledPlan },
        });
        const outcome = await applyOperations(makeCtx(api), wire(), { startedAt: Date.now() });
        expect(outcome).toMatchObject({ remaining: 0, failed: [] });
        expect(outcome.plan.status).toBe("partially_applied");
        expect(api.calls.map((call) => call.route)).toEqual(["admin.products.batch", "admin.mcp.plans.show"]);
    });

    it("reads the plan when another call completed it first", async () => {
        const api = stubApi({
            "admin.products.batch": { data: { updated: [1, 2, 3] } },
            "admin.mcp.plans.complete": refuse(409, "E_MCP_PLAN_STATE"),
            "admin.mcp.plans.show": { data: plan({ status: "applied", result: { applied: 3, skipped: [], failed: [] } }) },
        });
        const outcome = await applyOperations(makeCtx(api), wire(), { startedAt: Date.now() });
        expect(outcome.plan.status).toBe("applied");
    });

    it("splits a stored query off the path and finds skipped batch ids", () => {
        expect(splitTarget("/api/v1/admin/products/4?force=1")).toEqual({
            path: "/api/v1/admin/products/4",
            query: { force: "1" },
        });
        expect(splitTarget("/x")).toEqual({ path: "/x" });
        expect(skippedIds({ update: [{ id: 1 }, { id: 2 }], delete: [5, 6] }, { data: { updated: [1], deleted: [6] } })).toEqual([
            2, 5,
        ]);
        expect(skippedIds({ id: 1 }, { data: { id: 1 } })).toEqual([]);
        expect(planAdminPage({ operations: [{ idx: 0, route: "admin.taxRates.destroy", item_count: 1 }] })).toBe("taxRates");
    });
});

describe("jobs_get", () => {
    it("answers a product export's progress in percent, never a file", async () => {
        const api = stubApi({
            "admin.mcp.jobs.product_exports.show": (request: ApiRequest) => {
                expect(request.path).toBe("/api/v1/admin/mcp/jobs/product-exports/42");
                return { data: { id: 42, status: "running", progress: 0.375, row_count: 800, finished_at: null } };
            },
        });
        const out = await runOk(jobsGet, { handle: "product_export:42" }, makeCtx(api));
        expect(out).toMatchObject({ kind: "product_export", status: "running", progress: 38, row_count: 800 });
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/products/export/history");
    });

    it("answers a plan's status with its approval link while it waits", async () => {
        const api = stubApi({
            "admin.mcp.plans.show": { data: plan({ tier: 3, status: "awaiting_approval", approval_url: "https://dashboard/a" }) },
        });
        const out = await runOk(jobsGet, { handle: ID }, makeCtx(api));
        expect(out).toMatchObject({ kind: "products_bulk", status: "awaiting_approval", admin_url: "https://dashboard/a" });
        expect(out.plan).toMatchObject({ id: ID, operations: 2, result: null, expires_at: { jalali: expect.any(String) } });
    });

    it("refuses a product export to a role without the catalog permission", async () => {
        const grant = { ...makeGrant("staff"), capabilities: new Set<never>() };
        await expect(jobsGet.handler({ handle: "product_export:1" }, makeCtx(stubApi({}), grant))).rejects.toMatchObject({
            payload: { code: "ROLE_REQUIRED" },
        });
        expect(() => jobsGet.input.parse({ handle: "export:1" })).toThrow();
    });
});
