// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const me = vi.fn();

vi.mock("@raayti/sdk", () => ({
    BackendError: class BackendError extends Error {},
    createApiClient: () => ({ storefront: { GET: me } }),
}));
vi.mock("#/lib/auth", () => ({ CSRF_COOKIE: "admin_csrf", SESSION_COOKIE: "admin_session" }));
vi.mock("#/lib/api-origin", () => ({ apiOrigin: () => "http://api.test" }));
vi.mock("#/lib/tenant/current-tenant", () => ({ tenantRefFromHeaders: async () => "aurora" }));

const { GET } = await import("./route");

/**
 * The console's "log in as" landing. The platform impersonates a shop's primary owner by default,
 * so an `owner` membership must land on the dashboard exactly like an `admin` one; any other role
 * bounces to login without a session cookie.
 */
function landing() {
    return GET(
        new NextRequest("http://aurora.admin.raayti.localhost/api/impersonate?token=oat_abc", {
            headers: { host: "aurora.admin.raayti.localhost", "x-forwarded-proto": "https" },
        }),
    );
}

function meAs(role: string) {
    me.mockResolvedValue({
        data: { user: { id: "7", email: "owner@aurora.test", role }, customer: null, impersonated_by: 1 },
    });
}

describe("GET /api/impersonate", () => {
    beforeEach(() => me.mockReset());

    it.each(["owner", "admin"])("seeds a session and opens the dashboard for an %s membership", async (role) => {
        meAs(role);
        const response = await landing();
        expect(response.headers.get("location")).toBe("https://aurora.admin.raayti.localhost/dashboard");
        const session = response.cookies.get("admin_session");
        expect(session).toBeDefined();
        expect(JSON.parse(session!.value)).toMatchObject({ token: "oat_abc", userId: 7, tenantSlug: "aurora" });
    });

    it.each(["staff", "customer"])("bounces a %s to login without a session", async (role) => {
        meAs(role);
        const response = await landing();
        expect(response.headers.get("location")).toBe("https://aurora.admin.raayti.localhost/login");
        expect(response.cookies.get("admin_session")).toBeUndefined();
    });
});
