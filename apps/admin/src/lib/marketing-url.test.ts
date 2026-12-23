import { describe, expect, it } from "vitest";

import { offersSignup, signupUrl } from "./marketing-url";

describe("signupUrl", () => {
    it.each([
        ["https://raayti.com", "https://raayti.com/signup?ref=login"],
        ["https://www.local.raayti.localhost:13143/", "https://www.local.raayti.localhost:13143/signup?ref=login"],
        [undefined, null],
        ["  ", null],
        ["raayti", null],
        ["javascript:alert(1)", null],
    ])("%j → %j", (site, url) => {
        expect(signupUrl(site)).toBe(url);
    });
});

describe("offersSignup", () => {
    it.each(["/", "/shops", "/en/shops", "/aurora/orders", "/invites-shop/dashboard"])("offers it for %s", (next) => {
        expect(offersSignup(next)).toBe(true);
    });
    it.each(["/invite", "/en/invite", "/oauth/consent?request=mar_x", "/en/oauth/consent"])("stays away from %s", (next) => {
        expect(offersSignup(next)).toBe(false);
    });
});
