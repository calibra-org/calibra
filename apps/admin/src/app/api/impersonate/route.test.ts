// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const staffMe = vi.fn();
const session = vi.fn();
const { BackendError } = vi.hoisted(() => ({ BackendError: class BackendError extends Error {} }));

vi.mock("@raayti/sdk", () => ({ BackendError }));
vi.mock("#/lib/auth", () => ({ getSession: () => session() }));
vi.mock("#/lib/api", () => ({ bearerApiServer: () => ({ admin: { GET: staffMe } }) }));
vi.mock("#/lib/i18n/navigation", () => ({
    getPathname: ({ href, shop }: { href: string; shop: string | null }) => (shop ? `/${shop}${href === "/" ? "" : href}` : href),
}));

const { GET } = await import("./route");

/**
 * The console's "log in as" landing on the one admin host: an impersonation token (the API answers
 * `/staff/me` with the pinned shop and `impersonated_by`) lands on `/<shop>/dashboard` with its own
 * cookie; a plain account token or a refused one bounces to the sign-in page with no cookie.
 */
function landing(query = "?token=act_abc") {
    return GET(
        new NextRequest(`http://admin.raayti.localhost/api/impersonate${query}`, {
            headers: { host: "admin.raayti.localhost", "x-forwarded-proto": "https" },
        }),
    );
}

function meAs(impersonatedBy: number | null, slugs: string[] = ["aurora"]) {
    staffMe.mockResolvedValue({
        data: {
            data: {
                account: { id: 3 },
                memberships: slugs.map((slug, i) => ({
                    membership_id: i + 1,
                    role: "owner",
                    shop: { id: i + 1, slug, name: slug, logo: null, status: "active" },
                })),
                pending_invitations: 0,
                shops: { used: 0, max: 0 },
                impersonated_by: impersonatedBy,
            },
        },
    });
}

function impersonationCookie(response: Response & { cookies?: { get(name: string): { value: string } | undefined } }) {
    return (response as unknown as { cookies: { get(name: string): { value: string } | undefined } }).cookies.get(
        "admin_impersonation",
    );
}

describe("GET /api/impersonate", () => {
    beforeEach(() => {
        staffMe.mockReset();
        session.mockReset();
        session.mockResolvedValue(null);
    });

    it("pins the token to its shop and opens that shop's dashboard", async () => {
        meAs(9);
        const response = await landing();
        expect(staffMe).toHaveBeenCalledWith("/api/v1/staff/me", {});
        expect(response.status).toBe(303);
        expect(response.headers.get("location")).toBe("https://admin.raayti.localhost/aurora/dashboard");
        const cookie = impersonationCookie(response);
        expect(cookie).toBeDefined();
        expect(JSON.parse(cookie!.value)).toMatchObject({ token: "act_abc", shop: "aurora", operatorId: 9 });
        expect(response.headers.get("set-cookie")).toContain("admin_csrf=");
    });

    it("keeps the browser's own session and its CSRF value", async () => {
        session.mockResolvedValue({ token: "act_own", accountId: 1, email: "", displayName: "" });
        meAs(9);
        const response = await landing();
        expect(impersonationCookie(response)).toBeDefined();
        expect(response.headers.get("set-cookie")).not.toContain("admin_csrf=");
        expect(response.headers.get("set-cookie")).not.toContain("admin_session=");
    });

    it.each([
        ["a plain account token", null, ["aurora"]],
        ["a token that lists several shops", 9, ["aurora", "bazaar"]],
    ] as const)("refuses %s", async (_name, operator, slugs) => {
        meAs(operator, [...slugs]);
        const response = await landing();
        expect(response.headers.get("location")).toBe("https://admin.raayti.localhost/login");
        expect(impersonationCookie(response)).toBeUndefined();
    });

    it("refuses a token the API rejects", async () => {
        staffMe.mockRejectedValue(new BackendError("Unauthorized"));
        const response = await landing();
        expect(response.headers.get("location")).toBe("https://admin.raayti.localhost/login");
        expect(impersonationCookie(response)).toBeUndefined();
    });

    it("refuses a request without a token", async () => {
        const response = await landing("");
        expect(staffMe).not.toHaveBeenCalled();
        expect(response.headers.get("location")).toBe("https://admin.raayti.localhost/login");
    });
});
