import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { verifySignature } from "#/lib/revalidate/verify";

import { BeaconRateLimiter, beaconSignature, isSameOriginJson, readVisitorId, signVisitorId } from "./beacon-guard";
import { newVisitorId } from "./visit";

const SECRET = "k".repeat(40);

describe("beacon guard (security review finding 5)", () => {
    it("reads back only visitor ids this server signed", () => {
        const id = newVisitorId();
        const cookie = signVisitorId(id, SECRET);
        assert.equal(readVisitorId(cookie, SECRET), id);
        assert.equal(readVisitorId(id, SECRET), null, "a bare (browser-chosen) id");
        assert.equal(readVisitorId(`${"A".repeat(22)}.${cookie.split(".")[1]}`, SECRET), null, "another id with a copied mac");
        assert.equal(readVisitorId(cookie, "o".repeat(40)), null, "another key");
        assert.equal(readVisitorId(`${id}.`, SECRET), null);
        assert.equal(readVisitorId("not-an-id.x", SECRET), null);
        assert.equal(readVisitorId(undefined, SECRET), null);
    });

    it("signs the forwarded body the way the API verifies it, and signs nothing without a secret", () => {
        const body = JSON.stringify({ visitor_id: "x", metrics: [] });
        const header = beaconSignature(body, 1_796_000_000, SECRET);
        assert.equal(verifySignature(SECRET, header, body, 1_796_000_000), null);
        assert.equal(verifySignature(SECRET, header, `${body} `, 1_796_000_000), "mismatch");
        assert.equal(beaconSignature(body, 1_796_000_000, null), null);
    });

    it("accepts same-origin JSON only; a request without Sec-Fetch-Site is a script", () => {
        assert.equal(isSameOriginJson("application/json", "same-origin"), true);
        assert.equal(isSameOriginJson("application/json; charset=utf-8", "same-origin"), true);
        assert.equal(isSameOriginJson("application/json", null), false);
        assert.equal(isSameOriginJson("application/json", "cross-site"), false);
        assert.equal(isSameOriginJson("text/plain", "same-origin"), false);
        assert.equal(isSameOriginJson(null, "same-origin"), false);
    });

    it("limits beacons per address per minute, per address", () => {
        const limiter = new BeaconRateLimiter(3);
        assert.deepEqual(
            [1, 2, 3, 4].map(() => limiter.allow("1.2.3.4", 0)),
            [true, true, true, false],
        );
        assert.equal(limiter.allow("5.6.7.8", 10), true);
        assert.equal(limiter.allow("1.2.3.4", 60_000), true);
    });
});
