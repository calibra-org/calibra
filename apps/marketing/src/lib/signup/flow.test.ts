import { describe, expect, it } from "vitest";

import {
    type SignupFlow,
    adminLoginUrl,
    adminOriginFor,
    adminShopUrlFor,
    decodeFlash,
    decodeFlow,
    encodeFlash,
    encodeFlow,
    errorSearch,
    formatWait,
    initialView,
    isHandoffUrl,
    normaliseCode,
    normaliseSlugInput,
    pageErrorCode,
    readErrorSearch,
    readUtm,
    shopLinkFrom,
    signupCookieName,
    viewForFlow,
} from "./flow";

const FLOW: SignupFlow = { phone: "09121234567", sentAt: 1_700_000_000_000, ref: "hero", utm: { source: "instagram" } };
const TOKEN = { token: "svt_abcdefghijklmnop", key: "7d1c2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b" };
const WAIT = { seconds: "{n} ثانیهٔ دیگر", minutes: "{n} دقیقهٔ دیگر", hours: "{n} ساعت دیگر", soon: "کمی بعد" };
const ORIGIN = "https://dashboard.raayti.com";
const shopAdmin = (slug: string) => adminShopUrlFor(slug, undefined, "raayti.com");

describe("the signup cookie", () => {
    it("is __Host- prefixed only on an https origin", () => {
        expect(signupCookieName(true)).toBe("__Host-raayti_signup");
        expect(signupCookieName(false)).toBe("raayti_signup");
    });

    it("round-trips a flow with its token, key and shops", () => {
        const flow: SignupFlow = {
            ...FLOW,
            ...TOKEN,
            shops: [{ slug: "gol", name: "گل", adminUrl: "https://dashboard.raayti.com/gol" }],
            cap: 2,
            used: true,
            fresh: true,
            kind: "digital",
            until: 1_700_001_200_000,
        };
        expect(decodeFlow(encodeFlow(flow), shopAdmin)).toEqual(flow);
    });

    it.each([
        ["not JSON", "{"],
        ["a foreign phone", JSON.stringify({ ...FLOW, phone: "+15551234567" })],
        ["no send time", JSON.stringify({ ...FLOW, sentAt: "soon" })],
    ])("reads %s as no flow", (_label, raw) => {
        expect(decodeFlow(raw, shopAdmin)).toBeNull();
    });

    it("drops a malformed token or key, an unknown ref and a shop with a bad slug", () => {
        const flow = decodeFlow(
            JSON.stringify({
                ...FLOW,
                ref: "evil",
                token: "svt_<script>",
                key: TOKEN.key,
                shops: [{ slug: "Bad Slug", name: "x", adminUrl: "javascript:alert(1)" }],
            }),
            shopAdmin,
        );
        expect(flow).toEqual({ ...FLOW, ref: null });
    });

    it("rebuilds a shop's admin link from its slug, never the stored one", () => {
        const flow = decodeFlow(
            JSON.stringify({ ...FLOW, ...TOKEN, shops: [{ slug: "gol", name: "گل", adminUrl: "https://evil.example" }] }),
            shopAdmin,
        );
        expect(flow?.shops).toEqual([{ slug: "gol", name: "گل", adminUrl: "https://dashboard.raayti.com/gol" }]);
    });
});

describe("the step a request opens on", () => {
    it.each([
        ["no flow", null, "phone"],
        ["a code sent", FLOW, "code"],
        ["a verified phone with no shops", { ...FLOW, ...TOKEN }, "kind"],
        ["a kind chosen", { ...FLOW, ...TOKEN, kind: "food" }, "shop"],
        ["the kind skipped", { ...FLOW, ...TOKEN, kind: null }, "shop"],
        [
            "a verified phone with shops",
            { ...FLOW, ...TOKEN, shops: [{ slug: "gol", name: "گل", adminUrl: ORIGIN }] },
            "existing",
        ],
        [
            "shops, a new one chosen",
            { ...FLOW, ...TOKEN, fresh: true, shops: [{ slug: "gol", name: "گل", adminUrl: ORIGIN }] },
            "kind",
        ],
        [
            "shops at the cap",
            { ...FLOW, ...TOKEN, fresh: true, cap: 2, shops: [{ slug: "gol", name: "گل", adminUrl: ORIGIN }] },
            "existing",
        ],
    ] as const)("%s → %s", (_label, flow, step) => {
        expect(viewForFlow(flow as SignupFlow | null).step).toBe(step);
    });

    it("masks the number on the code step, in Persian digits", () => {
        expect(viewForFlow(FLOW)).toEqual({ step: "code", masked: "۰۹۱۲****۵۶۷", sentAt: FLOW.sentAt });
    });

    const base = {
        flow: null,
        flash: {},
        readySlug: undefined,
        adminOrigin: ORIGIN,
    };

    it("shows the paused screen for E_SIGNUP_PAUSED and the sign-in link for E_HANDOFF", () => {
        expect(initialView({ ...base, error: { code: "E_SIGNUP_PAUSED" } })).toEqual({ step: "paused" });
        expect(initialView({ ...base, error: { code: "E_HANDOFF" }, readySlug: "bahar" })).toEqual({
            step: "ready",
            slug: "bahar",
            loginUrl: `${ORIGIN}/login?from=signup&next=%2Fbahar`,
        });
        expect(initialView({ ...base, error: { code: "E_HANDOFF" }, readySlug: "evil.com/x" }).step).toBe("phone");
    });

    it("puts the flash's typed values back", () => {
        expect(initialView({ ...base, error: { code: "E_PHONE_INVALID" }, flash: { phone: "123" } })).toEqual({
            step: "phone",
            phone: "123",
        });
        expect(
            initialView({
                ...base,
                flow: { ...FLOW, ...TOKEN, kind: "food" },
                error: { code: "E_SLUG_TAKEN" },
                flash: { shopName: "بهار", slug: "bahar", suggestions: ["bahar-shop"], samples: false },
            }),
        ).toEqual({
            step: "shop",
            kind: "food",
            shopName: "بهار",
            slug: "bahar",
            suggestions: ["bahar-shop"],
            samples: false,
        });
    });
});

describe("handoff links", () => {
    it("builds shop pages on the one admin host, from the template or the site's admin layout", () => {
        expect(adminShopUrlFor("bahar", undefined, "raayti.com")).toBe("https://dashboard.raayti.com/bahar");
        expect(adminShopUrlFor("bahar", "http://admin.localhost:13101/{slug}/", "localhost:3003")).toBe(
            "http://admin.localhost:13101/bahar",
        );
    });

    it("takes the admin origin from the template: every shop shares it", () => {
        expect(adminOriginFor(undefined, "raayti.com")).toBe(ORIGIN);
        expect(adminOriginFor(undefined, "staging.raayti.com")).toBe("https://dashboard.staging.raayti.com");
        expect(adminOriginFor("https://admin.dev.raayti.localhost:13143/{slug}", "www.dev.raayti.localhost:13143")).toBe(
            "https://admin.dev.raayti.localhost:13143",
        );
        expect(adminOriginFor("not a url {slug}", "raayti.com")).toBe(ORIGIN);
    });

    it("signs in on the admin origin and lands on the shop's path", () => {
        expect(adminLoginUrl(ORIGIN, "gol")).toBe(`${ORIGIN}/login?next=%2Fgol`);
        expect(new URL(adminLoginUrl(ORIGIN, "gol", true)).searchParams.get("next")).toBe("/gol");
    });

    it("accepts exactly the admin origin's root-level handoff URL", () => {
        expect(isHandoffUrl(`${ORIGIN}/api/signup-handoff?code=sgh_abcdefghijklmnop`, ORIGIN)).toBe(true);
    });

    it.each([
        ["a foreign origin with the handoff path", "https://evil.example/api/signup-handoff?code=sgh_abcdefghijklmnop"],
        ["another raayti host", "https://bahar.admin.raayti.com/api/signup-handoff?code=sgh_abcdefghijklmnop"],
        ["the handoff under a shop's path", `${ORIGIN}/bahar/api/signup-handoff?code=sgh_abcdefghijklmnop`],
        ["plain http", "http://dashboard.raayti.com/api/signup-handoff?code=sgh_abcdefghijklmnop"],
        ["another port", "https://dashboard.raayti.com:8443/api/signup-handoff?code=sgh_abcdefghijklmnop"],
        ["another path", `${ORIGIN}/login?code=sgh_abcdefghijklmnop`],
        ["an extra parameter", `${ORIGIN}/api/signup-handoff?code=sgh_abcdefghijklmnop&next=https://evil.example`],
        ["credentials", "https://u:p@dashboard.raayti.com/api/signup-handoff?code=sgh_abcdefghijklmnop"],
        ["a fragment", `${ORIGIN}/api/signup-handoff?code=sgh_abcdefghijklmnop#x`],
        ["a short code", `${ORIGIN}/api/signup-handoff?code=sgh_x`],
        ["not a URL", "javascript:alert(1)"],
    ])("refuses %s", (_label, url) => {
        expect(isHandoffUrl(url, ORIGIN)).toBe(false);
    });

    it("rebuilds an existing shop's admin link from its slug, never the API's URL", () => {
        expect(shopLinkFrom({ slug: "gol", name: "گل", admin_url: "https://evil.example" }, undefined, "raayti.com")).toEqual({
            slug: "gol",
            name: "گل",
            adminUrl: "https://dashboard.raayti.com/gol",
        });
        expect(shopLinkFrom({ slug: "../x", name: "x" }, undefined, "raayti.com")).toBeNull();
    });
});

describe("typed values", () => {
    it("normalises a code typed in Persian or Arabic digits, with spaces", () => {
        expect(normaliseCode("۱۲ ۳٤٥")).toBe("12345");
        expect(normaliseCode(null)).toBe("");
    });

    it("tidies an address the way the API does", () => {
        expect(normaliseSlugInput("  Gol Shop_۱۴")).toBe("gol-shop-14");
        let typed = "";
        for (const key of "gol bahar") typed = normaliseSlugInput(typed + key);
        expect(typed).toBe("gol-bahar");
        expect(normaliseSlugInput("a..b--c")).toBe("a-b-c");
    });

    it("keeps only well-formed utm values", () => {
        const query: Record<string, string> = { utm_source: "instagram", utm_medium: "<b>", utm_campaign: "x".repeat(80) };
        expect(readUtm((name) => query[name])).toEqual({ source: "instagram", campaign: "x".repeat(64) });
        expect(readUtm(() => undefined)).toBeNull();
    });

    it("round-trips the flash and drops invalid suggestions", () => {
        const raw = encodeFlash({ phone: "0912", shopName: "بهار", slug: "bahar", suggestions: ["bahar-shop", "<x>"] });
        expect(decodeFlash(raw ?? undefined)).toEqual({
            phone: "0912",
            shopName: "بهار",
            slug: "bahar",
            suggestions: ["bahar-shop"],
        });
        expect(encodeFlash({})).toBeNull();
        expect(decodeFlash("{")).toEqual({});
    });
});

describe("refusals", () => {
    it("maps unknown API codes to E_GENERIC", () => {
        expect(pageErrorCode("E_SLUG_TAKEN")).toBe("E_SLUG_TAKEN");
        expect(pageErrorCode("E_PLAN_ARCHIVED")).toBe("E_GENERIC");
    });

    it.each([
        [undefined, "کمی بعد"],
        [45, "۴۵ ثانیهٔ دیگر"],
        [900, "۱۵ دقیقهٔ دیگر"],
        [901, "۱۶ دقیقهٔ دیگر"],
        [7200, "۲ ساعت دیگر"],
    ])("words a %s-second wait as «%s»", (seconds, text) => {
        expect(formatWait(seconds, WAIT)).toBe(text);
    });

    it("round-trips through the no-JS query, refusing unknown codes and absurd numbers", () => {
        const search = errorSearch({ code: "E_OTP_LOCKED", wait: 899.2, limit: 2 });
        expect(search).toEqual({ e: "E_OTP_LOCKED", w: "900", l: "2" });
        expect(readErrorSearch((name) => search?.[name])).toEqual({ code: "E_OTP_LOCKED", wait: 900, limit: 2 });
        expect(readErrorSearch((name) => ({ e: "E_NOPE" })[name])).toBeUndefined();
        expect(readErrorSearch((name) => ({ e: "E_DOWN", w: "-1", l: "1e9" })[name])).toEqual({ code: "E_DOWN" });
    });
});
