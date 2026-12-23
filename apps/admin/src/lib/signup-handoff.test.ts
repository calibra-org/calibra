// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import type { HandoffExchange, HandoffSession, SignupHandoffInput } from "./signup-handoff";

/**
 * The signup handoff route's decision (P8.5): cookie names and attributes per environment, redirect
 * targets, and the prefetch rule that keeps a link preview from spending the one-time code.
 * `cookie-names` reads `NODE_ENV` when it loads, so each environment re-imports the modules.
 */

const ORIGIN = "https://admin.raayti.com";
const CODE = `sgh_${"a".repeat(43)}`;

const SESSION: HandoffSession = {
    token: "act_test-token",
    accountId: 42,
    email: null,
    displayName: null,
    shop: "bahar",
    shopName: "گل‌فروشی بهار",
    ownerPhoneMasked: "0912****567",
    newShop: true,
};

const COPY = { lang: "fa", dir: "rtl" as const, title: "T", body: "B", proceed: "P", cancel: "C" };

async function load(env: "production" | "development") {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", env);
    return import("./signup-handoff");
}

function input(overrides: Partial<SignupHandoffInput> = {}): SignupHandoffInput {
    return {
        method: "GET",
        code: CODE,
        origin: ORIGIN,
        headers: new Headers(),
        exchange: vi.fn<HandoffExchange>(async () => SESSION),
        session: null,
        csrfCookie: null,
        csrfForm: null,
        csrfToken: "csrf-uuid",
        copy: COPY,
        ...overrides,
    };
}

/** `name=value; attr; attr` strings keyed by cookie name. */
function setCookies(response: Response): Map<string, string> {
    const map = new Map<string, string>();
    for (const line of response.headers.getSetCookie()) map.set(line.slice(0, line.indexOf("=")), line);
    return map;
}

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("signup handoff in production", () => {
    it("writes __Host- session, CSRF and welcome cookies and lands on the welcome dashboard", async () => {
        const { signupHandoffResponse } = await load("production");
        const exchange = vi.fn<HandoffExchange>(async () => SESSION);
        const response = await signupHandoffResponse(input({ exchange }));

        expect(exchange).toHaveBeenCalledWith(CODE);
        expect(response.status).toBe(303);
        expect(response.headers.get("location")).toBe(`${ORIGIN}/bahar/dashboard?welcome=1`);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(response.headers.get("referrer-policy")).toBe("no-referrer");

        const cookies = setCookies(response);
        expect([...cookies.keys()].sort()).toEqual([
            "__Host-admin_csrf",
            "__Host-admin_last_shop",
            "__Host-admin_session",
            "__Host-admin_welcome",
        ]);
        for (const line of cookies.values()) {
            expect(line).toMatch(/; Secure/i);
            expect(line).toMatch(/; Path=\//i);
            expect(line).not.toMatch(/; Domain=/i);
            expect(line).toMatch(/; SameSite=lax/i);
        }
        expect(cookies.get("__Host-admin_session")).toMatch(/; HttpOnly/i);
        expect(cookies.get("__Host-admin_session")).toMatch(/; Max-Age=604800/i);
        expect(cookies.get("__Host-admin_csrf")).not.toMatch(/; HttpOnly/i);
        expect(cookies.get("__Host-admin_welcome")).toMatch(/; HttpOnly/i);
        expect(cookies.get("__Host-admin_welcome")).toMatch(/; Max-Age=600/i);

        const session = JSON.parse(
            decodeURIComponent(cookies.get("__Host-admin_session")!.split(";")[0]!.split("=").slice(1).join("=")),
        );
        expect(session).toEqual({ token: "act_test-token", accountId: 42, email: "", displayName: "0912****567" });
    });

    it("tells the dashboard whether the shop is new or one the person came back to", async () => {
        const { decodeWelcome, signupHandoffResponse } = await load("production");
        const welcomeOf = async (newShop: boolean) => {
            const response = await signupHandoffResponse(input({ exchange: vi.fn(async () => ({ ...SESSION, newShop })) }));
            const line = setCookies(response).get("__Host-admin_welcome")!;
            return decodeWelcome(decodeURIComponent(line.split(";")[0]!.split("=").slice(1).join("=")));
        };
        expect((await welcomeOf(true))?.isNew).toBe(true);
        expect((await welcomeOf(false))?.isNew).toBe(false);
    });

    it.each([
        ["Sec-Purpose", "prefetch"],
        ["Sec-Purpose", "prefetch;prerender"],
        ["Purpose", "prefetch"],
        ["X-Purpose", "preview"],
    ])("answers a %s: %s request 204 without exchanging the code", async (header, value) => {
        const { signupHandoffResponse } = await load("production");
        const exchange = vi.fn<HandoffExchange>(async () => SESSION);
        const response = await signupHandoffResponse(input({ exchange, headers: new Headers({ [header]: value }) }));
        expect(response.status).toBe(204);
        expect(exchange).not.toHaveBeenCalled();
        expect(response.headers.getSetCookie()).toEqual([]);
        expect(response.headers.get("cache-control")).toBe("no-store");
    });

    it("sends a spent, expired or foreign code to the phone sign-in with no cookies", async () => {
        const { signupHandoffResponse } = await load("production");
        const response = await signupHandoffResponse(input({ exchange: vi.fn<HandoffExchange>(async () => null) }));
        expect(response.status).toBe(303);
        expect(response.headers.get("location")).toBe(`${ORIGIN}/login?from=signup`);
        expect(response.headers.getSetCookie()).toEqual([]);
        expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    });

    it.each([
        ["no code", { code: null }],
        ["an empty code", { code: "  " }],
        ["an oversized code", { code: `sgh_${"a".repeat(100)}` }],
        ["a code that is not ours", { code: "oat_whatever-whatever-whatever" }],
    ])("never calls the API for %s", async (_label, overrides) => {
        const { signupHandoffResponse } = await load("production");
        const exchange = vi.fn<HandoffExchange>(async () => SESSION);
        const response = await signupHandoffResponse(input({ exchange, ...overrides }));
        expect(exchange).not.toHaveBeenCalled();
        expect(response.headers.get("location")).toBe(`${ORIGIN}/login?from=signup`);
    });
});

describe("signup handoff on a dev server", () => {
    it("uses the plain cookie names without Secure", async () => {
        const { signupHandoffResponse } = await load("development");
        const response = await signupHandoffResponse(input({ origin: "https://admin.local.raayti.localhost:13135" }));
        const cookies = setCookies(response);
        expect([...cookies.keys()].sort()).toEqual(["admin_csrf", "admin_last_shop", "admin_session", "admin_welcome"]);
        for (const line of cookies.values()) expect(line).not.toMatch(/; Secure/i);
        expect(response.headers.get("location")).toBe("https://admin.local.raayti.localhost:13135/bahar/dashboard?welcome=1");
    });
});

describe("signup handoff login-CSRF guard", () => {
    const signedIn = { token: "act_other", accountId: 7, email: "a@x.test", displayName: "A" };

    it("shows a confirm page instead of spending the code when the browser is signed in", async () => {
        const { signupHandoffResponse } = await load("production");
        const exchange = vi.fn<HandoffExchange>(async () => SESSION);
        const response = await signupHandoffResponse(input({ exchange, session: signedIn, csrfCookie: "csrf-old" }));
        expect(exchange).not.toHaveBeenCalled();
        expect(response.status).toBe(200);
        expect(response.headers.getSetCookie()).toEqual([]);
        expect(response.headers.get("referrer-policy")).toBe("no-referrer");
        const html = await response.text();
        expect(html).toContain('action="/api/signup-handoff"');
        expect(html).toContain(`value="${CODE}"`);
        expect(html).toContain('name="csrf" value="csrf-old"');
    });

    it("exchanges on the confirm form's POST when the CSRF echo matches", async () => {
        const { signupHandoffResponse } = await load("production");
        const exchange = vi.fn<HandoffExchange>(async () => SESSION);
        const response = await signupHandoffResponse(
            input({ method: "POST", exchange, session: signedIn, csrfCookie: "csrf-old", csrfForm: "csrf-old" }),
        );
        expect(exchange).toHaveBeenCalledWith(CODE);
        expect(response.headers.get("location")).toBe(`${ORIGIN}/bahar/dashboard?welcome=1`);
    });

    it.each([
        ["a wrong echo", { csrfCookie: "csrf-old", csrfForm: "forged" }],
        ["no echo", { csrfCookie: "csrf-old", csrfForm: null }],
        ["no CSRF cookie", { csrfCookie: null, csrfForm: "" }],
    ])("refuses a POST with %s", async (_label, overrides) => {
        const { signupHandoffResponse } = await load("production");
        const exchange = vi.fn<HandoffExchange>(async () => SESSION);
        const response = await signupHandoffResponse(input({ method: "POST", exchange, ...overrides }));
        expect(exchange).not.toHaveBeenCalled();
        expect(response.headers.get("location")).toBe(`${ORIGIN}/login?from=signup`);
    });
});

describe("welcome payload", () => {
    it("round-trips and rejects anything malformed", async () => {
        const { decodeWelcome, encodeWelcome } = await load("production");
        expect(decodeWelcome(encodeWelcome({ shop: "بهار", phone: "0912****567", isNew: true }) ?? undefined)).toEqual({
            shop: "بهار",
            phone: "0912****567",
            isNew: true,
        });
        /** A cookie from before the flag, or one that is not a plain `true`, never claims a new shop. */
        expect(decodeWelcome(JSON.stringify({ shop: "بهار", phone: null }))).toEqual({ shop: "بهار", phone: null, isNew: false });
        expect(encodeWelcome({ shop: " ", phone: null, isNew: true })).toBeNull();
        expect(decodeWelcome(undefined)).toBeNull();
        expect(decodeWelcome("not json")).toBeNull();
        expect(decodeWelcome(JSON.stringify({ shop: 3 }))).toBeNull();
    });
});
