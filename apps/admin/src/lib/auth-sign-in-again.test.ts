// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const staffMe = vi.fn();
const membership = vi.fn();
const cookieJar = new Map<string, string>();
const rawRedirect = vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
});
const { BackendError } = vi.hoisted(() => ({
    BackendError: class BackendError extends Error {
        constructor(
            readonly status: number,
            readonly body: unknown = undefined,
        ) {
            super("failed");
        }
    },
}));

vi.mock("server-only", () => ({}));
vi.mock("@raayti/sdk", () => ({ BackendError }));
vi.mock("next/headers", () => ({
    cookies: async () => ({ get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined) }),
    headers: async () => new Headers({ "x-admin-url": "/aurora/orders?status=open" }),
}));
vi.mock("next/navigation", () => ({
    redirect: rawRedirect,
    notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
    },
}));
vi.mock("#/lib/api", () => ({
    bearerApiServer: () => ({
        admin: { GET: (path: string) => (path === "/api/v1/staff/me" ? staffMe() : membership()) },
    }),
}));
vi.mock("#/lib/i18n/navigation", () => ({
    redirect: ({ href }: { href: string }) => {
        throw new Error(`NEXT_REDIRECT ${href}`);
    },
}));

const { requireAccountMe, requireMembership, signedInForLogin } = await import("./auth");

const SESSION = JSON.stringify({ token: "act_own", accountId: 1, email: "a@b.c", displayName: "A" });
const EXPIRED_HOP = "/api/session/expired?locale=fa&next=%2Faurora%2Forders%3Fstatus%3Dopen";

/**
 * A refused token must never send the browser straight to `/login`: the sign-in page bounces a
 * browser with a session cookie back to `next`, and a server component cannot clear the cookie, so
 * the two redirected to each other forever. Guards hand a 401 to `/api/session/expired`, and the
 * sign-in page trusts a cookie only once `/staff/me` accepts its token.
 */
describe("server guards on a refused token", () => {
    beforeEach(() => {
        cookieJar.clear();
        cookieJar.set("admin_session", SESSION);
        staffMe.mockReset();
        membership.mockReset();
        rawRedirect.mockClear();
    });

    it("the shop guard hands a 401 to the cookie-clearing route", async () => {
        membership.mockRejectedValue(new BackendError(401));
        staffMe.mockRejectedValue(new BackendError(401));
        await expect(requireMembership("fa", "aurora")).rejects.toThrow(`NEXT_REDIRECT ${EXPIRED_HOP}`);
    });

    it("the account guard hands a 401 to the cookie-clearing route", async () => {
        staffMe.mockRejectedValue(new BackendError(401));
        await expect(requireAccountMe("fa")).rejects.toThrow(`NEXT_REDIRECT ${EXPIRED_HOP}`);
    });

    it("the account guard still sends a browser with no cookie straight to sign-in", async () => {
        cookieJar.clear();
        await expect(requireAccountMe("fa")).rejects.toThrow("NEXT_REDIRECT /login?next=%2Faurora%2Forders%3Fstatus%3Dopen");
    });
});

describe("signedInForLogin", () => {
    beforeEach(() => {
        cookieJar.clear();
        staffMe.mockReset();
    });

    it("skips the form only for a token the API accepts", async () => {
        cookieJar.set("admin_session", SESSION);
        staffMe.mockResolvedValue({ data: { data: { account: { id: 1 } } } });
        expect(await signedInForLogin("fa", false)).toBe(true);
    });

    it("shows the form when the cookie's token is refused", async () => {
        cookieJar.set("admin_session", SESSION);
        staffMe.mockRejectedValue(new BackendError(401));
        expect(await signedInForLogin("fa", false)).toBe(false);
    });

    it("shows the form on ?expired=1 without asking the API", async () => {
        cookieJar.set("admin_session", SESSION);
        expect(await signedInForLogin("fa", true)).toBe(false);
        expect(staffMe).not.toHaveBeenCalled();
    });

    it("shows the form with no cookie", async () => {
        expect(await signedInForLogin("fa", false)).toBe(false);
    });
});
