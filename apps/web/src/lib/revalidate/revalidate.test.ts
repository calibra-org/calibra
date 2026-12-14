import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

import { MAX_TAGS, readDelivery } from "./guard";
import { claimDelivery, releaseDelivery, type SharedLedger } from "./shared-ledger";
import {
    parseSignature,
    REPLAY_TTL_MS,
    ReplayGuard,
    SIGNATURE_WINDOW_SECONDS,
    signatureHeader,
    signPayload,
    verifySignature,
} from "./verify";

const SECRET = "s".repeat(48);
const NOW = 1_796_000_000;
const BODY = JSON.stringify({ tenant_slug: "electro", tags: ["t:electro:catalog"], id: "0b8c1d4e-2f3a-4b5c-9d6e-7f8091a2b3c4" });

describe("signature", () => {
    it("signs t + '.' + body with HMAC-SHA256 (independently recomputed)", () => {
        const expected = createHmac("sha256", SECRET).update(`${NOW}.${BODY}`).digest("hex");
        assert.equal(signPayload(SECRET, NOW, BODY), expected);
        assert.equal(signatureHeader(SECRET, NOW, BODY), `t=${NOW},v1=${expected}`);
    });

    it("accepts a fresh, matching signature at both edges of the window", () => {
        assert.equal(verifySignature(SECRET, signatureHeader(SECRET, NOW, BODY), BODY, NOW), null);
        const early = signatureHeader(SECRET, NOW - SIGNATURE_WINDOW_SECONDS, BODY);
        const late = signatureHeader(SECRET, NOW + SIGNATURE_WINDOW_SECONDS, BODY);
        assert.equal(verifySignature(SECRET, early, BODY, NOW), null);
        assert.equal(verifySignature(SECRET, late, BODY, NOW), null);
    });

    it("refuses timestamps just outside the window", () => {
        const old = signatureHeader(SECRET, NOW - SIGNATURE_WINDOW_SECONDS - 1, BODY);
        const future = signatureHeader(SECRET, NOW + SIGNATURE_WINDOW_SECONDS + 1, BODY);
        assert.equal(verifySignature(SECRET, old, BODY, NOW), "stale");
        assert.equal(verifySignature(SECRET, future, BODY, NOW), "stale");
    });

    it("refuses a tampered body, another secret, and a re-dated signature", () => {
        const header = signatureHeader(SECRET, NOW, BODY);
        assert.equal(verifySignature(SECRET, header, BODY.replace("electro", "aurora"), NOW), "mismatch");
        assert.equal(verifySignature("x".repeat(48), header, BODY, NOW), "mismatch");
        const digest = header.split("v1=")[1];
        assert.equal(verifySignature(SECRET, `t=${NOW + 1},v1=${digest}`, BODY, NOW), "mismatch");
    });

    it("accepts any matching v1 among several (secret rotation)", () => {
        const good = signPayload(SECRET, NOW, BODY);
        assert.equal(verifySignature(SECRET, `t=${NOW},v1=${"0".repeat(64)},v1=${good}`, BODY, NOW), null);
    });

    for (const [header, reason] of [
        [null, "missing"],
        ["", "missing"],
        ["v1=abc", "malformed"],
        [`t=${NOW}`, "malformed"],
        [`t=abc,v1=${"a".repeat(64)}`, "malformed"],
        [`t=${NOW},v1=${"a".repeat(63)}`, "malformed"],
        [`t=${NOW},v1=${"g".repeat(64)}`, "malformed"],
        [`t=${NOW},=x`, "malformed"],
    ] as const) {
        it(`classifies ${JSON.stringify(header)} as ${reason}`, () => {
            assert.equal(verifySignature(SECRET, header, BODY, NOW), reason);
        });
    }

    it("parses upper-case hex and ignores unknown schemes", () => {
        const parsed = parseSignature(`t=${NOW},v0=zzz,v1=${"AB".repeat(32)}`);
        assert.deepEqual(parsed, { timestamp: NOW, digests: ["ab".repeat(32)] });
    });
});

describe("ReplayGuard", () => {
    it("claims an id once inside the TTL, again after it", () => {
        const guard = new ReplayGuard();
        assert.equal(guard.claim("a", 0), true);
        assert.equal(guard.claim("a", REPLAY_TTL_MS - 1), false);
        assert.equal(guard.claim("a", REPLAY_TTL_MS), true);
    });

    it("lets a released id (a failed delivery) be retried", () => {
        const guard = new ReplayGuard();
        assert.equal(guard.claim("a", 0), true);
        guard.release("a");
        assert.equal(guard.claim("a", 1), true);
    });

    it("stays bounded, dropping the oldest ids first", () => {
        const guard = new ReplayGuard(REPLAY_TTL_MS, 2);
        guard.claim("a", 0);
        guard.claim("b", 1);
        guard.claim("c", 2);
        assert.equal(guard.claim("a", 3), true);
        assert.equal(guard.claim("c", 4), false);
    });
});

describe("readDelivery", () => {
    const body = (value: unknown) => JSON.stringify(value);
    const base = { tenant_slug: "electro", tags: ["t:electro", "t:electro:product:12"], id: "abcdef12" };

    it("accepts the shop's own tags and dedupes them", () => {
        const read = readDelivery(body({ ...base, tags: ["t:electro:catalog", "t:electro:catalog", "t:electro"] }));
        assert.deepEqual(read, {
            ok: true,
            delivery: { tenantSlug: "electro", tags: ["t:electro:catalog", "t:electro"], id: "abcdef12" },
        });
    });

    it("accepts the blog's tags", () => {
        const tags = ["t:electro:posts", "t:electro:postindex", "t:electro:postrefs", "t:electro:posttax", "t:electro:post:7"];
        assert.deepEqual(readDelivery(body({ ...base, tags })), {
            ok: true,
            delivery: { tenantSlug: "electro", tags, id: "abcdef12" },
        });
        assert.deepEqual(readDelivery(body({ ...base, tags: ["t:electro:post:x"] })), { ok: false, reason: "foreign-tag" });
    });

    it("refuses the whole delivery when one tag is another shop's", () => {
        assert.deepEqual(readDelivery(body({ ...base, tags: ["t:electro:catalog", "t:aurora:catalog"] })), {
            ok: false,
            reason: "foreign-tag",
        });
        assert.deepEqual(readDelivery(body({ ...base, tags: ["catalog"] })), { ok: false, reason: "foreign-tag" });
    });

    for (const [label, value] of [
        ["no slug", { ...base, tenant_slug: undefined }],
        ["a bad slug", { ...base, tenant_slug: "Electro" }],
        ["the build placeholder", { ...base, tenant_slug: "__shell__", tags: ["t:__shell__"] }],
        ["no id", { ...base, id: undefined }],
        ["a short id", { ...base, id: "abc" }],
        ["an id with symbols", { ...base, id: "abcdefg$" }],
        ["no tags", { ...base, tags: [] }],
        ["tags not an array", { ...base, tags: "t:electro" }],
        ["a non-string tag", { ...base, tags: ["t:electro", 4] }],
        ["too many tags", { ...base, tags: Array.from({ length: MAX_TAGS + 1 }, (_, i) => `t:electro:product:${i}`) }],
        ["an array body", [base]],
        ["a null body", null],
    ] as const) {
        it(`refuses ${label} as invalid-shape`, () => {
            assert.deepEqual(readDelivery(body(value)), { ok: false, reason: "invalid-shape" });
        });
    }

    it("refuses a non-JSON body", () => {
        assert.deepEqual(readDelivery("{"), { ok: false, reason: "invalid-json" });
    });

    it("accepts exactly MAX_TAGS tags", () => {
        const tags = Array.from({ length: MAX_TAGS }, (_, i) => `t:electro:product:${i + 1}`);
        const read = readDelivery(body({ ...base, tags }));
        assert.equal(read.ok, true);
    });
});

describe("claimDelivery (replay across replicas)", () => {
    /** One shared store, as Redis `SET NX` would be, seen by two replicas with their own local guards. */
    function sharedStore(): SharedLedger & { down: boolean } {
        const taken = new Set<string>();
        const store = {
            down: false,
            write: async () => true,
            expiredAt: () => 0,
            async claimDelivery(id: string) {
                if (store.down) return null;
                if (taken.has(id)) return false;
                taken.add(id);
                return true;
            },
            async releaseDelivery(id: string) {
                taken.delete(id);
            },
        };
        return store;
    }

    it("a delivery applied on replica A is a duplicate on replica B", async () => {
        const store = sharedStore();
        assert.equal(await claimDelivery(new ReplayGuard(), store, "abcdef12", NOW), true);
        assert.equal(await claimDelivery(new ReplayGuard(), store, "abcdef12", NOW), false);
    });

    it("a released (failed) delivery is accepted again by either replica", async () => {
        const store = sharedStore();
        const a = new ReplayGuard();
        assert.equal(await claimDelivery(a, store, "abcdef12", NOW), true);
        await releaseDelivery(a, store, "abcdef12");
        assert.equal(await claimDelivery(new ReplayGuard(), store, "abcdef12", NOW), true);
    });

    it("falls back to the local guard when the shared store is down or absent", async () => {
        const store = sharedStore();
        store.down = true;
        const a = new ReplayGuard();
        assert.equal(await claimDelivery(a, store, "abcdef12", NOW), true);
        assert.equal(await claimDelivery(a, store, "abcdef12", NOW), false);
        assert.equal(await claimDelivery(new ReplayGuard(), null, "abcdef12", NOW), true);
    });
});
