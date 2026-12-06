// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const staffMe = vi.fn();
const session = vi.fn();
const impersonation = vi.fn();
const { BackendError } = vi.hoisted(() => ({
    BackendError: class BackendError extends Error {
        constructor(readonly status: number) {
            super("failed");
        }
    },
}));

vi.mock("@raayti/sdk", () => ({ BackendError }));
vi.mock("#/lib/auth", () => ({ getSession: () => session(), getImpersonation: () => impersonation() }));
vi.mock("#/lib/api", () => ({
    bearerApiServer: ({ token }: { token: string }) => ({ admin: { GET: () => staffMe(token) } }),
}));
vi.mock("#/lib/i18n/navigation", () => ({
    getPathname: ({ href, locale }: { href: string; locale: string }) =>
        locale === "en" ? `/en${href === "/" ? "" : href}` : href,
}));

const { GET } = await import("./route");

const OWN = { token: "act_own", accountId: 1, email: "", displayName: "" };
const PINNED = { token: "act_imp", shop: "aurora", operatorId: 9, expiresAt: Date.now() + 60_000 };

/** Tokens the API refuses with a 401; every other token answers `/staff/me`. */
function refuse(...tokens: string[]) {
    staffMe.mockImplementation(async (token: string) => {
        if (tokens.includes(token)) throw new BackendError(401);
        return { data: { data: {} } };
    });
}

function hop(next = "/aurora/orders", locale = "fa") {
    const query = new URLSearchParams({ locale, next });
    return GET(
        new NextRequest(`http://admin.raayti.localhost/api/session/expired?${query.toString()}`, {
            headers: { host: "admin.raayti.localhost", "x-forwarded-proto": "https" },
        }),
    );
}

/** The cookies the response expires (`Max-Age=0`). */
function expired(response: Response): string[] {
    return response.headers
        .getSetCookie()
        .filter((cookie) => /max-age=0/i.test(cookie))
        .map((cookie) => cookie.split("=", 1)[0] ?? "");
}

/**
 * A server guard that got a 401 hands off here instead of redirecting to `/login` directly: the
 * sign-in page sends a browser with a session cookie back to `next`, so a refused token that stayed
 * in its cookie looped between the two until the browser gave up (a password change elsewhere, a
 * reset, a revoked impersonation).
 */
describe("GET /api/session/expired", () => {
    beforeEach(() => {
        staffMe.mockReset();
        session.mockReset();
        impersonation.mockReset();
        session.mockResolvedValue(OWN);
        impersonation.mockResolvedValue(null);
    });

    it("clears a refused session and opens the sign-in form with next", async () => {
        refuse("act_own");
        const response = await hop();
        expect(response.status).toBe(303);
        expect(response.headers.get("location")).toBe("https://admin.raayti.localhost/login?next=%2Faurora%2Forders");
        expect(expired(response)).toEqual(
            expect.arrayContaining(["admin_session", "admin_csrf", "admin_impersonation", "admin_last_shop"]),
        );
    });

    it("keeps the locale of the page that was refused", async () => {
        refuse("act_own");
        const response = await hop("/en/shops", "en");
        expect(response.headers.get("location")).toBe("https://admin.raayti.localhost/en/login?next=%2Fen%2Fshops");
    });

    it("clears a refused impersonation, keeps the person's own session and goes back to the page", async () => {
        impersonation.mockResolvedValue(PINNED);
        refuse("act_imp");
        const response = await hop();
        expect(response.headers.get("location")).toBe("https://admin.raayti.localhost/aurora/orders");
        expect(expired(response)).toEqual(["admin_impersonation"]);
    });

    it("drops a refused session but keeps a live impersonation and its CSRF value", async () => {
        impersonation.mockResolvedValue(PINNED);
        refuse("act_own");
        const response = await hop("/shops");
        expect(response.headers.get("location")).toBe("https://admin.raayti.localhost/login?next=%2Fshops");
        expect(expired(response)).toEqual(expect.arrayContaining(["admin_session", "admin_last_shop"]));
        expect(expired(response)).not.toContain("admin_impersonation");
        expect(expired(response)).not.toContain("admin_csrf");
    });

    it("never signs out a token the API still accepts, and shows the form instead of bouncing", async () => {
        refuse();
        const response = await hop();
        expect(expired(response)).toEqual([]);
        expect(response.headers.get("location")).toBe("https://admin.raayti.localhost/login?next=%2Faurora%2Forders&expired=1");
    });

    it("treats an outage as no refusal", async () => {
        staffMe.mockRejectedValue(new Error("ECONNREFUSED"));
        const response = await hop();
        expect(expired(response)).toEqual([]);
        expect(response.headers.get("location")).toContain("expired=1");
    });

    it("refuses an unsafe next", async () => {
        refuse("act_own");
        const response = await hop("/api/impersonate?token=act_x");
        expect(response.headers.get("location")).toBe("https://admin.raayti.localhost/login");
    });
});
