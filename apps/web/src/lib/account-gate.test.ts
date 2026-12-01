import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { guestSignInRedirect } from "#/lib/account-gate";
import { safeNext } from "#/lib/safe-next";

const options = { hasSession: false, locales: ["fa", "en"], defaultLocale: "fa" };

describe("guestSignInRedirect", () => {
    it("sends a guest from any account page to the sign-in, coming back to it", () => {
        assert.equal(guestSignInRedirect("/account", "", options), "/login?next=%2Faccount");
        assert.equal(
            guestSignInRedirect("/account/orders", "?tab=delivered", options),
            "/login?next=%2Faccount%2Forders%3Ftab%3Ddelivered",
        );
        assert.equal(
            guestSignInRedirect("/account/orders/12/return", "", options),
            "/login?next=%2Faccount%2Forders%2F12%2Freturn",
        );
    });

    it("keeps a non-default locale prefix on the sign-in, never in `next`", () => {
        assert.equal(guestSignInRedirect("/en/account/alerts", "", options), "/en/login?next=%2Faccount%2Falerts");
        assert.equal(guestSignInRedirect("/en/account", "", options), "/en/login?next=%2Faccount");
    });

    it("lets a request with a session cookie through (an expired one is the page hole's job)", () => {
        assert.equal(guestSignInRedirect("/account/orders", "", { ...options, hasSession: true }), null);
    });

    it("leaves every other path alone", () => {
        for (const path of ["/", "/cart", "/checkout", "/accounts", "/account-help", "/en", "/en/cart", "/product/account"]) {
            assert.equal(guestSignInRedirect(path, "", options), null, path);
        }
    });

    it("produces a `next` the sign-in page accepts", () => {
        const location = guestSignInRedirect("/account/lists/3", "", options)!;
        const next = new URLSearchParams(location.split("?")[1]).get("next") ?? undefined;
        assert.equal(safeNext(next), "/account/lists/3");
    });
});
