/**
 * The shared cache handlers against an in-memory fake of the few Redis commands they use: two
 * "replicas" are simulated by clearing the per-process state (L1 + ledger mirror) between steps, so
 * a bust written by one is seen by the other only through the shared store.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import CalibraRouteCache, { entryTags, packEnvelope, renderStartedAt, unpackEnvelope } from "./isr-handler.mjs";
import { ByteLru, l1 } from "./l1.mjs";
import {
    claimDelivery,
    currentEpoch,
    EPOCH_FIELD,
    expiredAt,
    l1Trusted,
    refresh,
    releaseDelivery,
    resetLedgerForTests,
    verdict,
    write,
} from "./ledger.mjs";
import { LOCAL_ONLY_TAG, LOCAL_ONLY_TTL_MS, localOnlyStore } from "./quota.mjs";
import { metrics, setRedisForTests } from "./redis.mjs";
import { decodeEntry, encodeEntry, createUseCacheHandler } from "./use-cache-handler.mjs";

/** A fake of the ioredis surface the handlers use. `down` makes every command reject. */
class FakeRedis {
    constructor() {
        this.status = "ready";
        this.down = false;
        /** @type {Map<string, Buffer>} */
        this.kv = new Map();
        /** @type {Map<string, Map<string, string>>} */
        this.hashes = new Map();
        /** @type {Map<string, Map<string, number>>} */
        this.zsets = new Map();
        this.calls = [];
    }
    guard(name) {
        this.calls.push(name);
        if (this.down) throw new Error("connection is closed");
    }
    async getBuffer(k) {
        this.guard("get");
        return this.kv.get(k) ?? null;
    }
    async set(k, v, ...args) {
        this.guard("set");
        if (args.includes("NX") && this.kv.has(k)) return null;
        this.kv.set(k, Buffer.from(v));
        return "OK";
    }
    async hget(k, f) {
        this.guard("hget");
        return this.hashes.get(k)?.get(f) ?? null;
    }
    async hsetnx(k, f, v) {
        this.guard("hsetnx");
        const h = this.hashes.get(k) ?? new Map();
        this.hashes.set(k, h);
        if (h.has(f)) return 0;
        h.set(f, v);
        return 1;
    }
    async del(k) {
        this.guard("del");
        this.kv.delete(k);
    }
    async zrangebyscore(k, min, max) {
        this.guard("zrangebyscore");
        const lo = Number(min);
        const hi = max === "+inf" ? Infinity : Number(max);
        return [...(this.zsets.get(k) ?? new Map())].filter(([, s]) => s >= lo && s <= hi).map(([m]) => m);
    }
    async hmget(k, ...fields) {
        this.guard("hmget");
        const h = this.hashes.get(k) ?? new Map();
        return fields.map((f) => h.get(f) ?? null);
    }
    multi() {
        const ops = [];
        const chain = {
            hset: (k, obj) => (
                ops.push(() => {
                    const h = this.hashes.get(k) ?? new Map();
                    for (const [f, v] of Object.entries(obj)) h.set(f, v);
                    this.hashes.set(k, h);
                }),
                chain
            ),
            zadd: (k, score, member) => (
                ops.push(() => {
                    const z = this.zsets.get(k) ?? new Map();
                    z.set(member, score);
                    this.zsets.set(k, z);
                }),
                chain
            ),
            incrby: (k, n) => (
                ops.push(() => {
                    const next = Number(this.kv.get(k)?.toString() ?? 0) + n;
                    this.kv.set(k, Buffer.from(String(next)));
                    return next;
                }),
                chain
            ),
            expire: () => (ops.push(() => 1), chain),
            hdel: (k, ...fields) => (ops.push(() => fields.forEach((f) => this.hashes.get(k)?.delete(f))), chain),
            zremrangebyscore: (k, lo, hi) => (
                ops.push(() => {
                    for (const [m, s] of this.zsets.get(k) ?? []) if (s >= lo && s <= hi) this.zsets.get(k).delete(m);
                }),
                chain
            ),
            exec: async () => {
                this.guard("exec");
                return ops.map((op) => [null, op() ?? 1]);
            },
        };
        return chain;
    }
}

/** Forget everything this "process" knows, as a second replica would. */
function switchReplica() {
    l1().clear();
    localOnlyStore().clear();
    resetLedgerForTests();
}

/** The keys of shared cache entries (not the ledger, quota counters or delivery claims). */
function entryKeys() {
    return [...fake.kv.keys()].filter((k) => k.startsWith("next:uc:") || k.startsWith("next:isr:"));
}

function pendingEntry(bytes, tags, timestamp = Date.now()) {
    return Promise.resolve({
        value: new ReadableStream({
            start(c) {
                c.enqueue(new TextEncoder().encode(bytes));
                c.close();
            },
        }),
        tags,
        stale: 300,
        timestamp,
        expire: 3600,
        revalidate: 300,
    });
}

async function text(entry) {
    return new TextDecoder().decode(await new Response(entry.value).arrayBuffer());
}

let fake;
beforeEach(() => {
    fake = new FakeRedis();
    setRedisForTests(fake);
    switchReplica();
});

describe("ByteLru", () => {
    test("evicts the least recently used entry once the byte budget is exceeded", () => {
        const lru = new ByteLru(10);
        lru.set("a", 1, 4);
        lru.set("b", 2, 4);
        lru.get("a");
        lru.set("c", 3, 4);
        assert.equal(lru.get("b"), undefined);
        assert.equal(lru.get("a"), 1);
        assert.equal(lru.get("c"), 3);
        assert.equal(lru.bytes, 8);
    });

    test("never keeps a value larger than the whole budget", () => {
        const lru = new ByteLru(10);
        lru.set("big", 1, 11);
        assert.equal(lru.size, 0);
    });
});

describe("ledger", () => {
    test("an immediate bust (`{ expire: 0 }` or none) expires the tag now; `max` only marks it stale", async () => {
        const before = Date.now() - 1;
        const epoch = await currentEpoch();
        await write(["t:electro:catalog"], { expire: 0 });
        assert.equal(verdict(["t:electro:catalog"], before, epoch), "miss");
        await write(["t:electro:design"], { expire: 3600 });
        assert.equal(verdict(["t:electro:design"], before, epoch), "stale");
        assert.equal(verdict(["t:aurora:catalog"], before, epoch), "fresh");
    });

    test("another replica learns a bust through the shared store", async () => {
        const stored = Date.now() - 1;
        const epoch = await currentEpoch();
        await write(["t:electro:catalog"]);
        switchReplica();
        assert.equal(await refresh(), true);
        assert.equal(verdict(["t:electro:catalog"], stored, epoch), "miss");
        assert.equal(verdict(["t:aurora:catalog"], stored, epoch), "fresh");
    });

    test("a write while Redis is down applies locally, reports failure, and is replayed later", async () => {
        const epoch = await currentEpoch();
        fake.down = true;
        const stored = Date.now() - 1;
        assert.equal(await write(["t:electro:product:7"]), false);
        assert.equal(verdict(["t:electro:product:7"], stored, epoch), "miss");
        assert.equal(verdict(["t:electro:other-kind"], stored, epoch), "fresh");
        fake.down = false;
        await write(["t:electro:other"]);
        assert.ok(fake.hashes.get("next:tags").has("t:electro:other"));
        assert.ok(fake.hashes.get("next:tags").has("t:electro:product:7"));
    });

    test("without a shared store the ledger is local and always trusted", async () => {
        setRedisForTests(null);
        assert.equal(await write(["t:x"]), true);
        assert.equal(await refresh(), true);
        assert.equal(l1Trusted(), true);
        assert.ok(expiredAt(["t:x"]) > 0);
    });

    test("L1 is not trusted once the ledger has not synced for a minute", async () => {
        await refresh();
        assert.equal(l1Trusted(), true);
        assert.equal(l1Trusted(Date.now() + 61_000), false);
    });
});

describe("use-cache handlers", () => {
    test("encode/decode round-trips an entry and rejects garbage", () => {
        const raw = encodeEntry({ tags: ["t:a"], timestamp: 1 }, new Uint8Array([1, 2, 3]));
        const decoded = decodeEntry(raw);
        assert.deepEqual([...decoded.value], [1, 2, 3]);
        assert.deepEqual(decoded.meta.tags, ["t:a"]);
        assert.equal(decodeEntry(Buffer.from("nonsense")), null);
    });

    test("remote: a second replica serves the first one's entry from Redis", async () => {
        const handler = createUseCacheHandler({ namespace: "uc", shared: true });
        await handler.set("k1", pendingEntry("electro-products", ["t:electro", "t:electro:catalog"]));
        switchReplica();
        await handler.refreshTags();
        const hit = await handler.get("k1", []);
        assert.equal(await text(hit), "electro-products");
        assert.deepEqual(hit.tags, ["t:electro", "t:electro:catalog"]);
    });

    test("remote: a bust on one replica misses on the other, and other shops stay cached", async () => {
        const handler = createUseCacheHandler({ namespace: "uc", shared: true });
        const at = Date.now() - 5;
        await handler.set("electro", pendingEntry("e", ["t:electro", "t:electro:catalog"], at));
        await handler.set("aurora", pendingEntry("a", ["t:aurora", "t:aurora:catalog"], at));
        await handler.updateTags(["t:electro:catalog"], { expire: 0 });
        switchReplica();
        await handler.refreshTags();
        assert.equal(await handler.get("electro", []), undefined);
        assert.equal(await text(await handler.get("aurora", [])), "a");
    });

    test("remote: a stale mark serves the entry with revalidate -1", async () => {
        const handler = createUseCacheHandler({ namespace: "uc", shared: true });
        await handler.set("k", pendingEntry("v", ["t:s:design"], Date.now() - 5));
        await handler.updateTags(["t:s:design"], { expire: 600 });
        const hit = await handler.get("k", []);
        assert.equal(hit.revalidate, -1);
    });

    test("remote: Redis down is a miss, never a throw", async () => {
        const handler = createUseCacheHandler({ namespace: "uc", shared: true });
        fake.down = true;
        await handler.set("k", pendingEntry("v", ["t:s"]));
        switchReplica();
        assert.equal(await handler.get("k", []), undefined);
        assert.ok(metrics().redisErrors >= 1);
    });

    test("default (memory): never writes to Redis, still honours the shared ledger", async () => {
        const handler = createUseCacheHandler({ namespace: "mem", shared: false });
        await handler.set("k", pendingEntry("component", ["t:electro:design"], Date.now() - 5));
        assert.equal(fake.calls.includes("set"), false);
        await handler.refreshTags();
        assert.equal(await text(await handler.get("k", [])), "component");
        await write(["t:electro:design"]);
        assert.equal(await handler.get("k", []), undefined);
    });

    test("remote: a busted L1 entry falls through to the fresh entry another replica stored", async () => {
        const handler = createUseCacheHandler({ namespace: "uc", shared: true });
        await handler.set("k", pendingEntry("old", ["t:electro", "t:electro:design"], Date.now() - 10));
        const [stored] = entryKeys();
        await handler.updateTags(["t:electro:design"], { expire: 0 });
        await new Promise((r) => setTimeout(r, 2));
        /** Replica A re-rendered after the bust and wrote the fresh value; this replica's L1 still holds "old". */
        const fresh = {
            tags: ["t:electro", "t:electro:design"],
            stale: 300,
            timestamp: Date.now(),
            expire: 3600,
            revalidate: 300,
            epoch: await currentEpoch(),
        };
        fake.kv.set(stored, encodeEntry(fresh, new TextEncoder().encode("new")));
        await handler.refreshTags();
        assert.equal(await text(await handler.get("k", [])), "new");
        fake.calls.length = 0;
        assert.equal(await text(await handler.get("k", [])), "new");
        assert.equal(fake.calls.includes("get"), false);
    });

    test("a soft tag busted after the entry was stored is a miss", async () => {
        const handler = createUseCacheHandler({ namespace: "uc", shared: true });
        await handler.set("k", pendingEntry("v", ["t:s"], Date.now() - 5));
        await write(["_N_T_/bazaar/s/fa"]);
        assert.equal(await handler.get("k", ["_N_T_/bazaar/s/fa"]), undefined);
    });
});

describe("route (ISR) handler", () => {
    const page = (tag) => ({
        kind: "APP_PAGE",
        html: "<p>shell</p>",
        rscData: Buffer.from("rsc"),
        headers: { "x-next-cache-tags": tag },
        status: 200,
    });

    test("envelopes round-trip through gzip + v8 and tags come from the header", () => {
        const envelope = {
            value: page("t:electro,t:electro:catalog"),
            lastModified: 5,
            tags: entryTags(page("t:a,t:b"), ["t:c"]),
        };
        assert.deepEqual(unpackEnvelope(packEnvelope(envelope)).tags, ["t:a", "t:b", "t:c"]);
        assert.equal(unpackEnvelope(Buffer.from("x")), null);
    });

    test("a shell stored by one replica is served by another, keyed by build id", async () => {
        const a = new CalibraRouteCache({ serverDistDir: "/nonexistent/server" });
        await a.set("/bazaar/electro/fa", page("t:electro,t:electro:catalog"), {
            cacheControl: { revalidate: 300, expire: 3600 },
        });
        assert.ok(entryKeys().some((k) => k.startsWith("next:isr:") && k.endsWith("/bazaar/electro/fa")));
        switchReplica();
        const b = new CalibraRouteCache({ serverDistDir: "/nonexistent/server" });
        const hit = await b.get("/bazaar/electro/fa");
        assert.equal(hit.value.html, "<p>shell</p>");
        assert.deepEqual(hit.cacheControl, { revalidate: 300, expire: 3600 });
    });

    test("a bust through revalidateTag on one replica makes the shell a miss on the other; other shops stay", async () => {
        const a = new CalibraRouteCache({});
        await a.set("/bazaar/electro/fa", page("t:electro,t:electro:catalog"), {});
        await a.set("/bazaar/aurora/fa", page("t:aurora,t:aurora:catalog"), {});
        await new Promise((r) => setTimeout(r, 2));
        await a.revalidateTag(["t:electro:catalog"], { expire: 0 });
        switchReplica();
        const b = new CalibraRouteCache({});
        assert.equal(await b.get("/bazaar/electro/fa"), null);
        assert.equal((await b.get("/bazaar/aurora/fa")).value.html, "<p>shell</p>");
    });

    test("a bust that lands while a render runs leaves its shell stale (stamped at the read, not the store)", async () => {
        const a = new CalibraRouteCache({});
        assert.equal(await a.get("/race"), null);
        await new Promise((r) => setTimeout(r, 3));
        await write(["t:race:design"]);
        await new Promise((r) => setTimeout(r, 3));
        await a.set("/race", page("t:race,t:race:design"), {});
        switchReplica();
        assert.equal(await new CalibraRouteCache({}).get("/race"), null);
    });

    test("a busted shell in L1 falls through to the fresh shell another replica stored", async () => {
        const b = new CalibraRouteCache({});
        await b.set("/bazaar/electro/fa", page("t:electro,t:electro:design"), {});
        const [stored] = entryKeys();
        await new Promise((r) => setTimeout(r, 2));
        await b.revalidateTag(["t:electro:design"], { expire: 0 });
        await new Promise((r) => setTimeout(r, 2));
        /** Replica A re-rendered after the bust; this replica's L1 still holds the pre-bust shell. */
        const fresh = { ...page("t:electro,t:electro:design"), html: "<p>new</p>" };
        fake.kv.set(
            stored,
            packEnvelope({
                value: fresh,
                lastModified: Date.now(),
                tags: ["t:electro", "t:electro:design"],
                epoch: await currentEpoch(),
            }),
        );
        assert.equal((await b.get("/bazaar/electro/fa")).value.html, "<p>new</p>");
    });

    test("without a prior read the stamp is now", () => {
        const now = Date.now();
        assert.equal(renderStartedAt("/never-read", now), now);
    });

    test("Redis down: misses and no-ops, no throw", async () => {
        const a = new CalibraRouteCache({});
        fake.down = true;
        await a.set("/x", page("t:s"), {});
        switchReplica();
        assert.equal(await new CalibraRouteCache({}).get("/x"), null);
    });
});

describe("shared store guards (security review findings 1, 2, 7)", () => {
    const page = (tag, status = 200) => ({
        kind: "APP_PAGE",
        html: "<p>page</p>",
        rscData: Buffer.from("rsc"),
        headers: { "x-next-cache-tags": tag },
        status,
    });

    test("a lost ledger (evicted `next:tags`) makes every entry written before it a miss on every replica", async () => {
        const handler = createUseCacheHandler({ namespace: "uc", shared: true });
        const route = new CalibraRouteCache({});
        await handler.set("k", pendingEntry("pre-loss", ["t:electro", "t:electro:deals"], Date.now() - 5));
        await route.set("/bazaar/electro/fa/deals", page("t:electro,t:electro:deals"), {});
        fake.hashes.delete("next:tags");
        switchReplica();
        await handler.refreshTags();
        assert.equal(await handler.get("k", []), undefined);
        assert.equal(await new CalibraRouteCache({}).get("/bazaar/electro/fa/deals"), null);
        assert.ok(fake.hashes.get("next:tags").get(EPOCH_FIELD));
    });

    test("an entry from the previous ledger also misses in this replica's own L1", async () => {
        const handler = createUseCacheHandler({ namespace: "uc", shared: true });
        await handler.refreshTags();
        await handler.set("k", pendingEntry("v", ["t:electro"], Date.now() - 5));
        assert.equal(await text(await handler.get("k", [])), "v");
        fake.hashes.delete("next:tags");
        resetLedgerForTests();
        await handler.refreshTags();
        assert.equal(await handler.get("k", []), undefined);
    });

    test("an unstamped (legacy) entry in Redis is a miss", async () => {
        const handler = createUseCacheHandler({ namespace: "uc", shared: true });
        await handler.refreshTags();
        fake.kv.set("next:uc:legacy", encodeEntry({ tags: ["t:s"], timestamp: Date.now() }, new Uint8Array([1])));
        assert.equal(await handler.get("legacy", []), undefined);
    });

    test("a not-found render is served locally for a minute and never written to Redis", async () => {
        const a = new CalibraRouteCache({});
        await a.set("/bazaar/electro/fa/product/nope", page("t:electro,t:electro:catalog", 404), {});
        assert.deepEqual(entryKeys(), []);
        assert.equal((await a.get("/bazaar/electro/fa/product/nope")).value.status, 404);
        const slot = localOnlyStore().get(a.localKey("/bazaar/electro/fa/product/nope"));
        slot.storedAt -= LOCAL_ONLY_TTL_MS + 1;
        assert.equal(await a.get("/bazaar/electro/fa/product/nope"), null);
        switchReplica();
        assert.equal(await new CalibraRouteCache({}).get("/bazaar/electro/fa/product/nope"), null);
    });

    test("a redirect render (3xx) stays local like a not-found one; a 200 is shared", async () => {
        const a = new CalibraRouteCache({});
        await a.set("/bazaar/electro/fa/pages/old", page("t:electro,t:electro:page:4", 301), {});
        await a.set("/bazaar/electro/fa/pages/moved", page("t:electro,t:electro:page:4", 308), {});
        assert.deepEqual(entryKeys(), []);
        assert.equal((await a.get("/bazaar/electro/fa/pages/old")).value.status, 301);
        await a.set("/bazaar/electro/fa/pages/4", page("t:electro,t:electro:page:4", 200), {});
        assert.equal(entryKeys().length, 1);
    });

    test("a loader entry tagged local-only (a cached 'no such slug') never reaches Redis", async () => {
        const handler = createUseCacheHandler({ namespace: "uc", shared: true });
        await handler.set("miss", pendingEntry("null", ["t:electro", "t:electro:catalog", LOCAL_ONLY_TAG], Date.now() - 5));
        assert.deepEqual(entryKeys(), []);
        assert.equal(await text(await handler.get("miss", [])), "null");
        await write(["t:electro:catalog"]);
        assert.equal(await handler.get("miss", []), undefined);
    });

    test("past its hourly byte budget a shop's entries stay in-process; other shops still share", async () => {
        process.env.CACHE_SHOP_QUOTA_MB = "0.00002";
        try {
            const handler = createUseCacheHandler({ namespace: "uc", shared: true });
            await handler.set("e1", pendingEntry("x".repeat(15), ["t:electro"]));
            await handler.set("e2", pendingEntry("x".repeat(15), ["t:electro"]));
            await handler.set("a1", pendingEntry("x".repeat(15), ["t:aurora"]));
            assert.deepEqual(entryKeys().sort(), ["next:uc:a1", "next:uc:e1"]);
            assert.equal(await text(await handler.get("e2", [])), "x".repeat(15));
            assert.ok(metrics().quotaDenied >= 1);
        } finally {
            delete process.env.CACHE_SHOP_QUOTA_MB;
        }
    });

    test("a webhook delivery id is claimed once across replicas and can be released for a retry", async () => {
        assert.equal(await claimDelivery("d-1"), true);
        switchReplica();
        assert.equal(await claimDelivery("d-1"), false);
        await releaseDelivery("d-1");
        assert.equal(await claimDelivery("d-1"), true);
        fake.down = true;
        assert.equal(await claimDelivery("d-2"), null);
        setRedisForTests(null);
        assert.equal(await claimDelivery("d-3"), null);
    });
});
