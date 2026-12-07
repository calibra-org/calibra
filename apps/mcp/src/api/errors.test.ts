import { describe, expect, it } from "vitest";

import { AuthChallenge, canStepUp, mapApiError, ToolError } from "./errors";

const WRITE = { access: "read_write" as const, adminUrl: "https://dashboard.raayti.test/volta/orders" };
const READ = { access: "read" as const, stepUp: true, adminUrl: WRITE.adminUrl };

const envelope = (code: string, extra: Record<string, unknown> = {}) => ({ errors: [{ message: "No", code, ...extra }] });

describe("API error mapping", () => {
    it.each([
        [403, envelope("E_ROLE_REQUIRED", { required: "admin" }), "ROLE_REQUIRED"],
        [403, envelope("E_MCP_READ_ONLY"), "READ_ONLY"],
        [403, envelope("E_AI_DISABLED"), "AI_DISABLED"],
        [403, envelope("E_AI_STAFF_ACCESS"), "AI_DISABLED"],
        [403, envelope("E_MCP_ROUTE_FORBIDDEN"), "NOT_AVAILABLE_OVER_AI"],
        [404, envelope("E_TENANT_NOT_FOUND"), "SHOP_UNAVAILABLE"],
        [404, envelope("E_ROUTE_NOT_FOUND"), "NOT_AVAILABLE_OVER_AI"],
        [404, envelope("E_ROW_NOT_FOUND"), "NOT_FOUND"],
        [409, envelope("E_AI_BUDGET_EXCEEDED", { metric: "customer_rows" }), "BUDGET_EXCEEDED"],
        [409, envelope("E_MCP_PLAN_STALE"), "PLAN_INVALID"],
        [409, envelope("E_IDEMPOTENCY_IN_FLIGHT"), "IN_PROGRESS"],
        [409, envelope("product_concurrent_edit"), "STALE"],
        [410, envelope("E_MOVED_TO_COMPOSER"), "USE_DRAFT"],
        [422, envelope("E_MCP_FIELD_FORBIDDEN", { field: "description", reason: "dlp" }), "FIELD_NOT_ALLOWED"],
        [422, envelope("E_MCP_FIELD_FORBIDDEN", { field: "to_status", reason: "phase_2" }), "PHASE_2"],
        [422, envelope("E_VALIDATION", { field: "name" }), "INVALID_INPUT"],
        [423, envelope("E_LOCKED", { locked_by: "Sara" }), "LOCKED"],
        [429, envelope("E_TOO_MANY_REQUESTS"), "RATE_LIMITED"],
        [501, envelope("E_NOT_IMPLEMENTED"), "NOT_AVAILABLE_OVER_AI"],
        [500, envelope("E_INTERNAL"), "UPSTREAM_ERROR"],
        [0, null, "UPSTREAM_ERROR"],
    ])("HTTP %d %o is %s", (status, body, code) => {
        expect(mapApiError({ status, body }, WRITE).payload.code).toBe(code);
    });

    it("carries the required role, field and dashboard link where they help", () => {
        expect(
            mapApiError({ status: 403, body: envelope("E_ROLE_REQUIRED", { required: "owner" }) }, WRITE).payload,
        ).toMatchObject({
            required_role: "owner",
        });
        expect(mapApiError({ status: 422, body: envelope("E_VALIDATION", { field: "name" }) }, WRITE).payload.field).toBe("name");
        expect(mapApiError({ status: 501, body: envelope("E_NOT_IMPLEMENTED") }, WRITE).payload.admin_url).toBe(WRITE.adminUrl);
    });

    it("gives the DLP fix only to DLP refusals", () => {
        const dlp = mapApiError(
            { status: 422, body: envelope("E_MCP_FIELD_FORBIDDEN", { field: "name", reason: "phone" }) },
            WRITE,
        );
        expect(dlp.payload.fix).toContain("phone numbers");
        const paid = mapApiError(
            { status: 422, body: envelope("E_MCP_FIELD_FORBIDDEN", { field: "city", reason: "paid_order" }) },
            WRITE,
        );
        expect(paid.payload.fix).not.toContain("phone numbers");
        expect(paid.payload.admin_url).toBe(WRITE.adminUrl);
    });

    it("fills Retry-After into the fix and marks rate limits retryable", () => {
        const payload = mapApiError({ status: 429, body: null, retryAfter: 17 }, WRITE).payload;
        expect(payload.fix).toContain("17");
        expect(payload.retryable).toBe(true);
        expect(mapApiError({ status: 404, body: null }, WRITE).payload.retryable).toBe(false);
    });

    it("answers a 401 with a re-auth challenge, not a tool error", () => {
        expect(() => mapApiError({ status: 401, body: null }, WRITE)).toThrow(AuthChallenge);
    });

    it("answers a read-only refusal on a read grant with insufficient_scope", () => {
        try {
            mapApiError({ status: 403, body: envelope("E_MCP_READ_ONLY") }, READ);
            expect.unreachable();
        } catch (error) {
            expect(error).toBeInstanceOf(AuthChallenge);
            expect((error as AuthChallenge).kind).toBe("insufficient_scope");
        }
    });

    it("answers a read-only refusal that re-consent cannot lift with a tool error", () => {
        const capped = mapApiError({ status: 403, body: envelope("E_MCP_READ_ONLY") }, { ...READ, stepUp: false });
        expect(capped.payload.code).toBe("READ_ONLY");
    });

    it("steps up only an OAuth grant whose read access is its own choice", () => {
        const grant = {
            kind: "oauth" as const,
            access: "read" as const,
            role: "admin" as const,
            policy: { staffMode: "read" as const },
        };
        expect(canStepUp(grant)).toBe(true);
        expect(canStepUp({ ...grant, role: "staff" })).toBe(false);
        expect(canStepUp({ ...grant, role: "staff", policy: { staffMode: "read_write" } })).toBe(true);
        expect(canStepUp({ ...grant, kind: "personal" })).toBe(false);
        expect(canStepUp({ ...grant, access: "read_write" })).toBe(false);
    });

    it("returns ToolError instances with a fix for every mapped code", () => {
        const error = mapApiError({ status: 404, body: envelope("E_ROW_NOT_FOUND") }, WRITE);
        expect(error).toBeInstanceOf(ToolError);
        expect(error.payload.fix.length).toBeGreaterThan(0);
    });
});
