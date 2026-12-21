import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildVisit, buildVitals, isVisitorId, newVisitorId, prefersNoTracking } from "#/lib/audience/visit";

const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const VISITOR = "AAAAAAAAAAAAAAAAAAAAAA";

const headers =
    (values: Record<string, string>) =>
    (name: string): string | null =>
        values[name] ?? null;

function build(body: Record<string, unknown>, values: Record<string, string> = {}) {
    return buildVisit({
        body,
        get: headers({ "user-agent": ANDROID, "accept-language": "fa-IR,fa;q=0.9,en;q=0.8", ...values }),
        visitorId: VISITOR,
        shopHost: "electro.shops.example",
    });
}

describe("buildVisit", () => {
    it("classifies a landing from Instagram on an Android phone", () => {
        const decision = build({ p: "/product/gooshi?utm_source=instagram&utm_campaign=yalda", r: "", w: 412, t: 5 });
        assert.equal(decision.kind, "record");
        if (decision.kind !== "record") return;
        assert.deepEqual(decision.payload, {
            visitor_id: VISITOR,
            path: "/product/gooshi",
            source: "social",
            source_name: "instagram",
            utm_campaign: "yalda",
            device: "mobile",
            os: "android",
            browser: "chrome",
            screen_width: 412,
            language: "fa-IR,fa;q=0.9,en;q=0.8",
            user_agent: ANDROID,
        });
    });

    it("never forwards the query string, and only passes order_key from the success page", () => {
        const success = build({ p: "/checkout/success?order_number=1042&order_key=abcdef0123456789abcdef0123456789" });
        assert.equal(success.kind === "record" && success.payload.path, "/checkout/success");
        assert.equal(success.kind === "record" && success.payload.order_key, "abcdef0123456789abcdef0123456789");

        const elsewhere = build({ p: "/account?order_key=abcdef0123456789abcdef0123456789&token=secret" });
        assert.equal(elsewhere.kind === "record" && elsewhere.payload.order_key, undefined);
        assert.equal(elsewhere.kind === "record" && elsewhere.payload.path, "/account");
    });

    it("drops prefetches, bots, automation and malformed bodies", () => {
        assert.deepEqual(build({ p: "/" }, { "sec-purpose": "prefetch" }), { kind: "drop", reason: "prefetch" });
        assert.deepEqual(build({ p: "/" }, { "user-agent": "Googlebot/2.1 (+http://www.google.com/bot.html)" }), {
            kind: "drop",
            reason: "bot",
        });
        assert.deepEqual(build({ p: "/", wd: true }), { kind: "drop", reason: "automation" });
        assert.deepEqual(build({ p: "https://evil.example/" }), { kind: "drop", reason: "invalid" });
        assert.deepEqual(build({}), { kind: "drop", reason: "invalid" });
    });

    it("drops a sales invoice's payable link: its path is a secret", () => {
        for (const p of ["/i/Ab3_x-9KqLmN0pRsTuVwYz", "/en/i/Ab3_x-9KqLmN0pRsTuVwYz?payment=success", "/i?t=x"]) {
            assert.deepEqual(build({ p }), { kind: "drop", reason: "private" }, p);
        }
        assert.equal(build({ p: "/iphone" }).kind, "record");
        const vitals = buildVitals({
            body: { k: "v", m: [{ n: "LCP", v: 900, id: "v5-1", p: "/i/Ab3_x-9KqLmN0pRsTuVwYz" }] },
            get: headers({ "user-agent": ANDROID }),
            visitorId: VISITOR,
        });
        assert.deepEqual(vitals, { kind: "drop", reason: "invalid" });
    });

    it("reads Client Hints and ignores a nonsense screen width", () => {
        const decision = build(
            { p: "/", w: "wide" },
            { "sec-ch-ua-mobile": "?0", "sec-ch-ua-platform": '"Windows"', "user-agent": ANDROID },
        );
        assert.equal(decision.kind, "record");
        if (decision.kind !== "record") return;
        assert.equal(decision.payload.os, "windows");
        assert.equal(decision.payload.screen_width, undefined);
    });
});

describe("visitor ids", () => {
    it("mints 128-bit base64url ids that validate, and rejects anything else", () => {
        const id = newVisitorId();
        assert.equal(isVisitorId(id), true);
        assert.notEqual(newVisitorId(), id);
        for (const bad of [null, undefined, "", "short", `${id}x`, "AAAAAAAAAAAAAAAAAAAAA="]) {
            assert.equal(isVisitorId(bad), false, String(bad));
        }
    });

    it("honours Global Privacy Control and Do Not Track", () => {
        assert.equal(prefersNoTracking(headers({ "sec-gpc": "1" })), true);
        assert.equal(prefersNoTracking(headers({ dnt: "1" })), true);
        assert.equal(prefersNoTracking(headers({ dnt: "0" })), false);
    });
});
