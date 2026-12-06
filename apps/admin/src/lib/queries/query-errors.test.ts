import { describe, expect, it } from "vitest";

import { ACCESS_RELOAD_WINDOW_MS, errorCodeOf, queryErrorAction, queryStoreName, queryStorePrefix } from "./query-errors";

/** What a background query failure does to the shop shell (`docs/multi-workspace.md` §5.2.4). */
const failure = (status: number, code?: string) => ({
    status,
    body: code === undefined ? {} : { errors: [{ message: "x", code }] },
});
const context = { locale: "fa", current: "/aurora/orders?tab=open", now: 1_000_000, lastReloadAt: null };

describe("errorCodeOf", () => {
    it.each<[unknown, string | null]>([
        [{ body: { errors: [{ code: "E_ROLE_REQUIRED" }] } }, "E_ROLE_REQUIRED"],
        [{ body: { code: "E_TENANT_NOT_FOUND" } }, "E_TENANT_NOT_FOUND"],
        [{ body: { errors: [] } }, null],
        [{ body: "text" }, null],
        [{}, null],
        [null, null],
    ])("%j → %s", (error, code) => {
        expect(errorCodeOf(error)).toBe(code);
    });
});

describe("queryErrorAction", () => {
    it("sends a 401 to sign-in with the current page as next, keeping the language", () => {
        expect(queryErrorAction(failure(401), context)).toEqual({
            kind: "signIn",
            href: "/login?next=%2Faurora%2Forders%3Ftab%3Dopen",
        });
        expect(queryErrorAction(failure(401), { ...context, locale: "en" })).toEqual({
            kind: "signIn",
            href: "/en/login?next=%2Faurora%2Forders%3Ftab%3Dopen",
        });
    });

    it.each([
        [404, "E_TENANT_NOT_FOUND"],
        [403, "E_ROLE_REQUIRED"],
        [503, "E_TENANT_UNAVAILABLE"],
    ])("reloads once on %i %s, the access having changed under the page", (status, code) => {
        expect(queryErrorAction(failure(status, code), context)).toEqual({ kind: "reload" });
    });

    it("does not reload again inside the window, and does once it has passed", () => {
        const error = failure(403, "E_ROLE_REQUIRED");
        expect(queryErrorAction(error, { ...context, lastReloadAt: context.now - ACCESS_RELOAD_WINDOW_MS + 1 })).toEqual({
            kind: "none",
        });
        expect(queryErrorAction(error, { ...context, lastReloadAt: context.now - ACCESS_RELOAD_WINDOW_MS })).toEqual({
            kind: "reload",
        });
    });

    it.each([
        ["a record's own 404", failure(404, "E_NOT_FOUND")],
        ["a 403 without a code", failure(403)],
        ["a validation error", failure(422, "E_VALIDATION_ERROR")],
        ["a server error", failure(500)],
        ["a network failure", new Error("offline")],
    ])("leaves %s to the screen", (_label, error) => {
        expect(queryErrorAction(error, context)).toEqual({ kind: "none" });
    });
});

describe("query cache stores", () => {
    it("names one store per origin, account and shop, all under the origin's prefix", () => {
        const aurora = queryStoreName("admin.raayti.com", 7, "aurora");
        const mehr = queryStoreName("admin.raayti.com", 7, "mehr");
        expect(aurora).not.toBe(mehr);
        expect(aurora).not.toBe(queryStoreName("admin.raayti.com", 8, "aurora"));
        expect(aurora.startsWith(queryStorePrefix("admin.raayti.com"))).toBe(true);
        expect(aurora.startsWith(queryStorePrefix("admin.staging.raayti.com"))).toBe(false);
    });
});
