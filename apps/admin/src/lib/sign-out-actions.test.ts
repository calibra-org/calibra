// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: Array<{ path: string; token: string | undefined; shop: string | undefined }> = [];
const post = vi.fn();
const cookieJar = new Map<string, string>();
const written: Array<{ name: string; maxAge: number | undefined }> = [];
const session = vi.fn();
const impersonation = vi.fn();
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
    cookies: async () => ({
        get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined),
        set: (name: string, _value: string, options?: { maxAge?: number }) => written.push({ name, maxAge: options?.maxAge }),
    }),
    headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
    redirect: (url: string) => {
        throw new Error(`NEXT_REDIRECT ${url}`);
    },
}));
vi.mock("#/lib/auth", () => ({ getSession: () => session(), getImpersonation: () => impersonation() }));
vi.mock("#/lib/api", () => ({
    bearerApiServer: ({ token, shop }: { token?: string; shop?: string }) => ({
        admin: {
            POST: (path: string) => {
                calls.push({ path, token, shop });
                return post(path);
            },
        },
    }),
    staffAuthApiServer: () => ({}),
}));
vi.mock("#/lib/i18n/navigation", () => ({ getPathname: ({ href }: { href: string }) => href }));

const { logoutAction, stopImpersonationAction } = await import("./auth-actions");
const { leaveShopAction, signOutForInviteAction } = await import("./account-actions");

const OWN = { token: "act_own", accountId: 1, email: "", displayName: "" };
const PINNED = { token: "act_imp", shop: "aurora", operatorId: 9, expiresAt: Date.now() + 60_000 };

const expiredNames = () => written.filter((cookie) => cookie.maxAge === 0).map((cookie) => cookie.name);

beforeEach(() => {
    calls.length = 0;
    written.length = 0;
    cookieJar.clear();
    post.mockReset();
    post.mockResolvedValue({ data: { data: {} } });
    session.mockReset();
    impersonation.mockReset();
});

/**
 * The impersonation has its own cookie, so expiring the cookies no longer revokes its token: every
 * sign-out must stop the impersonation on the API too, or the `/api/impersonate?token=…` history
 * entry reopens the shop as its owner for the rest of the 30 minutes.
 */
describe.each([
    ["logoutAction", () => logoutAction("fa")],
    ["signOutForInviteAction", () => signOutForInviteAction("fa")],
])("%s", (_name, signOut) => {
    it("revokes the impersonation in a browser with no session of its own", async () => {
        session.mockResolvedValue(null);
        impersonation.mockResolvedValue(PINNED);
        await signOut();
        expect(calls).toEqual([{ path: "/api/v1/staff/auth/impersonation/stop", token: "act_imp", shop: "aurora" }]);
        expect(expiredNames()).toContain("admin_impersonation");
    });

    it("revokes both the session and the impersonation", async () => {
        session.mockResolvedValue(OWN);
        impersonation.mockResolvedValue(PINNED);
        await signOut();
        expect(calls).toEqual(
            expect.arrayContaining([
                { path: "/api/v1/staff/auth/logout", token: "act_own", shop: undefined },
                { path: "/api/v1/staff/auth/impersonation/stop", token: "act_imp", shop: "aurora" },
            ]),
        );
        expect(calls).toHaveLength(2);
    });

    it("still clears the cookies when the revoke fails", async () => {
        session.mockResolvedValue(OWN);
        impersonation.mockResolvedValue(PINNED);
        post.mockRejectedValue(new BackendError(500));
        await signOut();
        expect(expiredNames()).toEqual(expect.arrayContaining(["admin_session", "admin_impersonation"]));
    });
});

describe("stopImpersonationAction", () => {
    it("revokes with the pinned shop and keeps the person's session", async () => {
        impersonation.mockResolvedValue(PINNED);
        await expect(stopImpersonationAction("aurora")).rejects.toThrow("NEXT_REDIRECT");
        expect(calls).toEqual([{ path: "/api/v1/staff/auth/impersonation/stop", token: "act_imp", shop: "aurora" }]);
        expect(expiredNames()).toEqual(["admin_impersonation"]);
    });
});

/** Any member may leave (staff included), so the shop list offers it outside the admin-only team page. */
describe("leaveShopAction", () => {
    it("leaves the named shop with the session token", async () => {
        session.mockResolvedValue(OWN);
        expect(await leaveShopAction("kasra", "fa")).toEqual({ ok: true, error: null });
        expect(calls).toEqual([{ path: "/api/v1/admin/team/leave", token: "act_own", shop: "kasra" }]);
    });

    it("drops the last-shop hint when it names the shop left", async () => {
        session.mockResolvedValue(OWN);
        cookieJar.set("admin_last_shop", "kasra");
        await leaveShopAction("kasra", "fa");
        expect(expiredNames()).toEqual(["admin_last_shop"]);
    });

    it("passes the last-owner refusal through as its code", async () => {
        session.mockResolvedValue(OWN);
        post.mockRejectedValue(new BackendError(409, { errors: [{ code: "E_LAST_OWNER" }] }));
        expect(await leaveShopAction("aurora", "fa")).toEqual({ ok: false, error: "E_LAST_OWNER" });
    });

    it("refuses without a session or with a bad slug", async () => {
        session.mockResolvedValue(null);
        expect((await leaveShopAction("kasra", "fa")).error).toBe("signed_out");
        session.mockResolvedValue(OWN);
        expect((await leaveShopAction("../x", "fa")).ok).toBe(false);
        expect(calls).toEqual([]);
    });
});
