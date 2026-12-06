// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const membership = vi.fn();
const { BackendError } = vi.hoisted(() => ({ BackendError: class BackendError extends Error {} }));

vi.mock("@raayti/sdk", () => ({
    BackendError,
    createApiClient: () => ({ admin: { GET: membership } }),
}));
vi.mock("#/lib/auth", () => ({ CSRF_COOKIE: "admin_csrf", SESSION_COOKIE: "admin_session" }));
vi.mock("#/lib/api-origin", () => ({ apiOrigin: () => "http://api.test" }));
vi.mock("#/lib/tenant/current-tenant", () => ({ tenantRefFromHeaders: async () => "aurora" }));

const { GET } = await import("./route");

/**
 * The console's "log in as" landing. The platform impersonates a shop's primary owner by default,
 * so an `owner` membership must land on the dashboard exactly like an `admin` one; a `staff`
 * membership, or an account that is not a member of the shop at all, bounces to login without a
 * session cookie.
 */
function landing() {
    return GET(
        new NextRequest("http://aurora.admin.raayti.localhost/api/impersonate?token=oat_abc", {
            headers: { host: "aurora.admin.raayti.localhost", "x-forwarded-proto": "https" },
        }),
    );
}

function membershipAs(role: "owner" | "admin" | "staff") {
    membership.mockResolvedValue({
        data: {
            data: {
                membership: { id: 7, role },
                account: { id: 3, email: "owner@aurora.test", display_name: "Sara Aurora" },
                shop: { id: 1, slug: "aurora", name: "Aurora", status: "active" },
                capabilities: {},
                impersonated_by: 1,
            },
        },
    });
}

describe("GET /api/impersonate", () => {
    /** A block body: a function returned from `beforeEach` runs as its cleanup, which would call the mock. */
    beforeEach(() => {
        membership.mockReset();
    });

    it.each(["owner", "admin"] as const)("seeds a session and opens the dashboard for an %s membership", async (role) => {
        membershipAs(role);
        const response = await landing();
        expect(membership).toHaveBeenCalledWith("/api/v1/admin/membership", {});
        expect(response.headers.get("location")).toBe("https://aurora.admin.raayti.localhost/dashboard");
        const session = response.cookies.get("admin_session");
        expect(session).toBeDefined();
        expect(JSON.parse(session!.value)).toMatchObject({
            token: "oat_abc",
            userId: 7,
            email: "owner@aurora.test",
            displayName: "Sara Aurora",
            tenantSlug: "aurora",
        });
    });

    it("bounces a staff membership to login without a session", async () => {
        membershipAs("staff");
        const response = await landing();
        expect(response.headers.get("location")).toBe("https://aurora.admin.raayti.localhost/login");
        expect(response.cookies.get("admin_session")).toBeUndefined();
    });

    it("bounces an account that is not a member of the shop to login without a session", async () => {
        membership.mockRejectedValue(new BackendError("Not found"));
        const response = await landing();
        expect(response.headers.get("location")).toBe("https://aurora.admin.raayti.localhost/login");
        expect(response.cookies.get("admin_session")).toBeUndefined();
    });
});
