import { describe, expect, it } from "vitest";

import { CSRF_COOKIE, IMPERSONATION_COOKIE, LAST_SHOP_COOKIE, SESSION_COOKIE } from "./cookie-names";
import {
    clearOwnSession,
    clearSession,
    type CookieWriter,
    IMPERSONATION_MAX_AGE_SECONDS,
    parseImpersonation,
    parseSession,
    tokenForShop,
    writeImpersonation,
    writeSession,
} from "./session-cookies";

/** The panel's cookies (`docs/multi-workspace.md` §2.3): host-only, `Path=/`, `SameSite=Lax`. */
function jar() {
    const set: { name: string; value: string; options: Parameters<CookieWriter["set"]>[2] }[] = [];
    const writer: CookieWriter = { set: (name, value, options) => set.push({ name, value, options }) };
    return { set, writer };
}

const session = { token: "act_1", accountId: 7, email: "team@raayti.dev", displayName: "Team" };

describe("writeSession / clearSession", () => {
    it("writes an httpOnly session and a script-readable CSRF value, both host-wide and Lax", () => {
        const { set, writer } = jar();
        writeSession(writer, session, "csrf-1");
        const byName = new Map(set.map((cookie) => [cookie.name, cookie]));
        expect(JSON.parse(byName.get(SESSION_COOKIE)!.value)).toEqual(session);
        expect(byName.get(SESSION_COOKIE)!.options).toMatchObject({ httpOnly: true, path: "/", sameSite: "lax" });
        expect(byName.get(CSRF_COOKIE)).toMatchObject({ value: "csrf-1", options: { httpOnly: false, path: "/" } });
        for (const cookie of set) expect(cookie.options).not.toHaveProperty("domain");
    });

    it("signs out of the session, the impersonation and the last-shop hint", () => {
        const { set, writer } = jar();
        clearSession(writer);
        expect(set.map((cookie) => cookie.name).sort()).toEqual(
            [CSRF_COOKIE, IMPERSONATION_COOKIE, LAST_SHOP_COOKIE, SESSION_COOKIE].sort(),
        );
        for (const cookie of set) expect(cookie.options?.maxAge).toBe(0);
    });

    it("drops only the person's own session after a 401, never an unrevoked impersonation", () => {
        const impersonating = jar();
        clearOwnSession(impersonating.writer, true);
        expect(impersonating.set.map((cookie) => cookie.name).sort()).toEqual([LAST_SHOP_COOKIE, SESSION_COOKIE].sort());

        const alone = jar();
        clearOwnSession(alone.writer, false);
        expect(alone.set.map((cookie) => cookie.name).sort()).toEqual([CSRF_COOKIE, LAST_SHOP_COOKIE, SESSION_COOKIE].sort());
        for (const cookie of [...impersonating.set, ...alone.set]) expect(cookie.options?.maxAge).toBe(0);
    });
});

describe("writeImpersonation", () => {
    it("never outlives the token, and adds a CSRF value only to a browser without a session", () => {
        const withSession = jar();
        writeImpersonation(
            withSession.writer,
            { token: "act_i", shop: "aurora", operatorId: 3, expiresAt: Date.now() + 10 * 60 * 1000 },
            false,
        );
        expect(withSession.set).toHaveLength(1);
        expect(withSession.set[0]!.options?.maxAge).toBeLessThanOrEqual(600);

        const fresh = jar();
        writeImpersonation(
            fresh.writer,
            { token: "act_i", shop: "aurora", operatorId: 3, expiresAt: Date.now() + 99 * 60 * 1000 },
            true,
        );
        expect(fresh.set.map((cookie) => cookie.name)).toEqual([IMPERSONATION_COOKIE, CSRF_COOKIE]);
        expect(fresh.set[0]!.options?.maxAge).toBe(IMPERSONATION_MAX_AGE_SECONDS);
    });
});

describe("parseSession", () => {
    it("reads a well-formed session", () => {
        expect(parseSession(JSON.stringify(session))).toEqual(session);
    });

    it.each([
        undefined,
        "",
        "not json",
        JSON.stringify({ token: "", accountId: 7 }),
        JSON.stringify({ token: "t" }),
        JSON.stringify({ token: "t", accountId: "7" }),
    ])("refuses %j", (raw) => {
        expect(parseSession(raw)).toBeNull();
    });
});

describe("parseImpersonation", () => {
    const value = { token: "act_i", shop: "aurora", operatorId: 3, expiresAt: 2_000 };

    it("reads a live impersonation and drops an expired one", () => {
        expect(parseImpersonation(JSON.stringify(value), 1_999)).toEqual(value);
        expect(parseImpersonation(JSON.stringify(value), 2_000)).toBeNull();
    });

    it("refuses a malformed one", () => {
        expect(parseImpersonation(JSON.stringify({ ...value, operatorId: "3" }), 0)).toBeNull();
        expect(parseImpersonation("{", 0)).toBeNull();
    });
});

describe("tokenForShop", () => {
    const impersonation = { token: "act_i", shop: "aurora", operatorId: 3, expiresAt: Date.now() + 60_000 };

    it("uses the impersonation token on its own shop only", () => {
        expect(tokenForShop(session, impersonation, "aurora")).toEqual({ token: "act_i", impersonating: true });
        expect(tokenForShop(session, impersonation, "mehr")).toEqual({ token: "act_1", impersonating: false });
    });

    it("has no token for another shop when only impersonating", () => {
        expect(tokenForShop(null, impersonation, "mehr")).toBeNull();
        expect(tokenForShop(null, null, "aurora")).toBeNull();
    });
});
