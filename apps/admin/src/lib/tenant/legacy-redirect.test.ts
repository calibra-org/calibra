import { describe, expect, it } from "vitest";

import { legacyRedirectTarget } from "./legacy-redirect";

/** Tests pass `root` explicitly so they don't depend on `NEXT_PUBLIC_ADMIN_ROOT`. */
const ROOT = "admin.raayti.com";

function answer(host: string, pathname: string, search = "", extra: { forwardedProto?: string; root?: string } = {}) {
    return legacyRedirectTarget({ host, pathname, search, root: extra.root ?? ROOT, forwardedProto: extra.forwardedProto });
}

function location(host: string, pathname: string, search = "", extra: { forwardedProto?: string; root?: string } = {}) {
    const result = answer(host, pathname, search, extra);
    return result?.kind === "redirect" ? result.location : result;
}

describe("legacyRedirectTarget", () => {
    it("leaves the canonical admin host and bare loopback hosts alone", () => {
        expect(answer("admin.raayti.com", "/aurora/orders")).toBeNull();
        expect(answer("localhost:13001", "/")).toBeNull();
        expect(answer("127.0.0.1:3001", "/")).toBeNull();
        expect(answer("[::1]:3001", "/")).toBeNull();
        expect(answer("admin.mw.raayti.localhost:13299", "/", "", { root: "admin.localhost" })).toBeNull();
    });

    it("sends an old <slug>.admin.<domain> host to dashboard.<domain> once the admin is renamed", () => {
        const root = "dashboard.raayti.com";
        expect(location("aurora.admin.raayti.com", "/orders", "?x=1", { root })).toBe(
            "https://dashboard.raayti.com/aurora/orders?x=1",
        );
        expect(answer("dashboard.raayti.com", "/aurora/orders", "", { root })).toBeNull();
    });

    it("moves any page to the shop path, keeping the rest of the path and the query", () => {
        expect(location("aurora.admin.raayti.com", "/orders", "?x=1")).toBe("https://admin.raayti.com/aurora/orders?x=1");
        expect(location("aurora.admin.raayti.com", "/orders/42/invoice")).toBe(
            "https://admin.raayti.com/aurora/orders/42/invoice",
        );
        expect(location("aurora.admin.raayti.com", "/")).toBe("https://admin.raayti.com/aurora");
        expect(location("MEHR.admin.raayti.com:443", "/settings/general")).toBe("https://admin.raayti.com/mehr/settings/general");
    });

    it("keeps an explicit locale prefix ahead of the shop", () => {
        expect(location("aurora.admin.raayti.com", "/en/orders", "?page=2")).toBe(
            "https://admin.raayti.com/en/aurora/orders?page=2",
        );
        expect(location("aurora.admin.raayti.com", "/en")).toBe("https://admin.raayti.com/en/aurora");
        expect(location("aurora.admin.raayti.com", "/fa/products")).toBe("https://admin.raayti.com/fa/aurora/products");
    });

    it("sends the sign-in page to the global login with next = the shop", () => {
        expect(location("aurora.admin.raayti.com", "/login", "?from=signup")).toBe(
            "https://admin.raayti.com/login?next=%2Faurora",
        );
        expect(location("aurora.admin.raayti.com", "/en/login")).toBe("https://admin.raayti.com/en/login?next=%2Faurora");
    });

    it("keeps the query of forgot and reset password", () => {
        expect(location("aurora.admin.raayti.com", "/forgot-password")).toBe("https://admin.raayti.com/forgot-password");
        expect(location("aurora.admin.raayti.com", "/reset-password", "?token=abc&invite=1")).toBe(
            "https://admin.raayti.com/reset-password?token=abc&invite=1",
        );
        expect(location("aurora.admin.raayti.com", "/en/reset-password", "?token=abc")).toBe(
            "https://admin.raayti.com/en/reset-password?token=abc",
        );
    });

    it("moves the token landings to the root, query kept", () => {
        expect(location("aurora.admin.raayti.com", "/api/signup-handoff", "?code=sgh_1")).toBe(
            "https://admin.raayti.com/api/signup-handoff?code=sgh_1",
        );
        expect(location("aurora.admin.raayti.com", "/api/impersonate", "?token=act_1")).toBe(
            "https://admin.raayti.com/api/impersonate?token=act_1",
        );
    });

    it("answers E_MOVED to stale-tab API and SSE calls", () => {
        expect(answer("aurora.admin.raayti.com", "/api/admin/orders")).toEqual({ kind: "moved" });
        expect(answer("aurora.admin.raayti.com", "/api/transmit/events")).toEqual({ kind: "moved" });
        expect(answer("aurora.admin.raayti.com", "/__transmit/events")).toEqual({ kind: "moved" });
        expect(answer("aurora.admin.raayti.com", "/api")).toEqual({ kind: "moved" });
    });

    it("maps the retired pages", () => {
        expect(location("aurora.admin.raayti.com", "/unknown-shop")).toBe("https://admin.raayti.com/");
        expect(location("aurora.admin.raayti.com", "/profile")).toBe("https://admin.raayti.com/account");
        expect(location("aurora.admin.raayti.com", "/en/profile")).toBe("https://admin.raayti.com/en/account");
    });

    it("never lets the rest escape the origin", () => {
        expect(location("aurora.admin.raayti.com", "//evil.com")).toBe("https://admin.raayti.com/aurora/evil.com");
        expect(location("aurora.admin.raayti.com", "/\\evil.com")).toBe("https://admin.raayti.com/aurora/evil.com");
        expect(location("aurora.admin.raayti.com", "/%2F%2Fevil.com")).toBe("https://admin.raayti.com/aurora/%2F%2Fevil.com");
        expect(location("aurora.admin.raayti.com", "\\\\evil.com/x")).toBe("https://admin.raayti.com/aurora/evil.com/x");
    });

    it("refuses a legacy host whose label is not a shop slug", () => {
        expect(answer("123.admin.raayti.com", "/orders")).toEqual({ kind: "notFound" });
        expect(answer("a.b.admin.raayti.com", "/orders")).toEqual({ kind: "notFound" });
        expect(answer("-x.admin.raayti.com", "/orders")).toEqual({ kind: "notFound" });
    });

    it("redirects a spin legacy host to that spin's admin host, keeping port and scheme", () => {
        expect(
            location("aurora.admin.mw.raayti.localhost:13299", "/orders", "?x=1", {
                forwardedProto: "https",
                root: "admin.localhost",
            }),
        ).toBe("https://admin.mw.raayti.localhost:13299/aurora/orders?x=1");
    });

    it("redirects the plain dev host against an admin.localhost root", () => {
        expect(location("aurora.admin.localhost:3001", "/orders", "", { root: "admin.localhost" })).toBe(
            "http://admin.localhost:3001/aurora/orders",
        );
    });

    it("ignores the port of a production legacy host", () => {
        expect(location("aurora.admin.raayti.com:8443", "/orders")).toBe("https://admin.raayti.com/aurora/orders");
    });
});
