import { describe, expect, it } from "vitest";

import { csrfMatches, isAllowedStaffPath, proxyShop, resolveLocale, safeUpstreamPath } from "./bff";

/** The same-origin proxies' shared rules (`docs/multi-workspace.md` §2.2). */
describe("proxyShop", () => {
    it.each<[string | undefined, string | null]>([
        ["aurora", "aurora"],
        ["gol-bahar2", "gol-bahar2"],
        ["42", null],
        ["login", null],
        ["en", null],
        ["Aurora", null],
        ["", null],
        [undefined, null],
    ])("%j → %j", (raw, shop) => {
        expect(proxyShop(raw)).toBe(shop);
    });
});

describe("safeUpstreamPath", () => {
    it("re-encodes each segment", () => {
        expect(safeUpstreamPath(["orders", "12"])).toBe("orders/12");
        expect(safeUpstreamPath(["pages", "درباره ما"])).toBe(`pages/${encodeURIComponent("درباره ما")}`);
    });

    it.each([[["..", "auth"]], [["..%2Fauth"]], [["%2E%2E"]], [["a%2Fb"]], [["a%5Cb"]], [["."]], [[""]], [[]], [undefined]])(
        "refuses %j, which could climb out of the API prefix",
        (segments) => {
            expect(safeUpstreamPath(segments)).toBeNull();
        },
    );

    it("keeps a literal percent that is not an escape", () => {
        expect(safeUpstreamPath(["50%off"])).toBe("50%25off");
    });
});

describe("csrfMatches", () => {
    it.each<[string | undefined, string | null, boolean]>([
        ["abc", "abc", true],
        ["abc", "abd", false],
        ["abc", null, false],
        [undefined, "abc", false],
        ["", "", false],
    ])("cookie %j, header %j → %s", (cookie, header, ok) => {
        expect(csrfMatches(cookie, header)).toBe(ok);
    });
});

describe("resolveLocale", () => {
    it.each<[string | null, string]>([
        ["en", "en"],
        ["en-US,fa;q=0.8", "fa"],
        ["fa;q=1", "fa"],
        ["de", "fa"],
        [null, "fa"],
    ])("%j → %s", (header, locale) => {
        expect(resolveLocale(header)).toBe(locale);
    });
});

describe("isAllowedStaffPath", () => {
    it.each([
        "me",
        "me/password",
        "me/email",
        "me/email/confirm",
        "me/phone/confirm",
        "invitations",
        "invitations/12/accept",
        "shops",
        "shops/summary",
        "auth/reauth",
        "auth/reauth/code",
        "oauth/requests/mar_AbC-12_xyzAbC-12_xyzAbC-12_xyzAb/deny",
    ])("forwards %s", (path) => {
        expect(isAllowedStaffPath(path)).toBe(true);
    });

    it.each([
        "auth/login",
        "auth/logout",
        "auth/handoff",
        "impersonation/stop",
        "invitations/lookup",
        "invitations/accept",
        "invitations/x/accept",
        "me/../auth/login",
        "admin/orders",
        "shops/summary/x",
        "shops/1",
        "oauth/requests/mar_abc",
        "oauth/requests/mar_abc/approve",
        "oauth/requests/abc/deny",
        "oauth/requests/mar_a.b/deny",
        "oauth/requests/mar_abc/deny/x",
        "oauth/token",
    ])("refuses %s", (path) => {
        expect(isAllowedStaffPath(path)).toBe(false);
    });
});
