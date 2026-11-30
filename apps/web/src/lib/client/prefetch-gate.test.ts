import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createPrefetchGate, internalPathname, isConstrained, mayPrefetch } from "#/lib/client/prefetch-gate";

/** A fake clock + timer queue: `advance(ms)` fires every timer that came due, in order. */
function fakeTime() {
    let now = 0;
    let timers: { at: number; run: () => void }[] = [];
    return {
        now: () => now,
        setTimer: (run: () => void, ms: number) => {
            timers.push({ at: now + ms, run });
        },
        advance(ms: number) {
            now += ms;
            const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at);
            timers = timers.filter((t) => t.at > now);
            for (const timer of due) timer.run();
        },
    };
}

function setup(overrides = {}) {
    const time = fakeTime();
    const gate = createPrefetchGate({ now: time.now, setTimer: time.setTimer, ...overrides });
    const armed: string[] = [];
    const ask = (key: string, lane: "intent" | "idle" = "intent") => gate.request(key, () => armed.push(key), lane);
    return { time, gate, armed, ask };
}

describe("prefetch gate", () => {
    it("runs at most two arms at once and frees a slot after slotMs", () => {
        const { time, armed, ask } = setup();
        ask("/a");
        ask("/b");
        ask("/c");
        assert.deepEqual(armed, ["/a", "/b"]);
        time.advance(1499);
        assert.deepEqual(armed, ["/a", "/b"]);
        time.advance(1);
        assert.deepEqual(armed, ["/a", "/b", "/c"]);
    });

    it("serves the newest intent first and keeps at most four waiting", () => {
        const { time, armed, ask } = setup();
        for (const key of ["/1", "/2", "/3", "/4", "/5", "/6", "/7"]) ask(key);
        assert.deepEqual(armed, ["/1", "/2"]);
        time.advance(1500);
        assert.deepEqual(armed.slice(2), ["/7", "/6"]);
        time.advance(1500);
        assert.deepEqual(armed.slice(4), ["/5", "/4"]);
        time.advance(1500);
        assert.equal(armed.length, 6, "/3 fell out of the four-slot queue");
    });

    it("arms an href once per dedupe window", () => {
        const { time, gate, armed, ask } = setup();
        assert.equal(ask("/a"), true);
        assert.equal(ask("/a"), false);
        assert.equal(gate.armed("/a"), true);
        time.advance(5 * 60_000);
        assert.equal(gate.armed("/a"), false);
        assert.equal(ask("/a"), true);
        assert.deepEqual(armed, ["/a", "/a"]);
    });

    it("runs idle arms only when no intent waits, and lets an intent overtake a queued idle", () => {
        const { time, armed, ask } = setup({ maxInFlight: 1 });
        ask("/home", "idle");
        ask("/deals", "idle");
        ask("/categories", "idle");
        ask("/p/1");
        ask("/categories");
        assert.deepEqual(armed, ["/home"]);
        time.advance(1500);
        time.advance(1500);
        time.advance(1500);
        time.advance(1500);
        assert.deepEqual(armed, ["/home", "/categories", "/p/1", "/deals"]);
    });

    it("keeps a slot free for intents while idle arms drain one at a time", () => {
        const { time, armed, ask } = setup();
        ask("/deals", "idle");
        ask("/category/a", "idle");
        ask("/category/b", "idle");
        assert.deepEqual(armed, ["/deals"]);
        ask("/product/x");
        assert.deepEqual(armed, ["/deals", "/product/x"], "the intent starts at once");
        time.advance(1500);
        assert.deepEqual(armed, ["/deals", "/product/x", "/category/a"]);
    });

    it("lets every URL arm again after a reset (the router dropped its cache)", () => {
        const { gate, armed, ask } = setup({ maxInFlight: 5 });
        ask("/a");
        assert.equal(ask("/a"), false);
        gate.reset();
        assert.equal(gate.armed("/a"), false);
        assert.equal(ask("/a"), true);
        assert.deepEqual(armed, ["/a", "/a"]);
    });

    it("drops a cancelled request", () => {
        const { time, gate, armed } = setup({ maxInFlight: 1 });
        const a = () => armed.push("/a");
        const b = () => armed.push("/b");
        gate.request("/a", a);
        gate.request("/b", b);
        gate.cancel("/b", b);
        time.advance(1500);
        assert.deepEqual(armed, ["/a"]);
        assert.equal(gate.armed("/b"), false);
    });
});

describe("prefetch rules", () => {
    it("treats Save-Data, 3g-or-slower and low-memory devices as constrained", () => {
        assert.equal(isConstrained({}), false);
        assert.equal(isConstrained({ effectiveType: "4g", deviceMemory: 8 }), false);
        assert.equal(isConstrained({ saveData: true, effectiveType: "4g" }), true);
        for (const effectiveType of ["slow-2g", "2g", "3g"]) assert.equal(isConstrained({ effectiveType }), true);
        assert.equal(isConstrained({ deviceMemory: 2 }), true);
        assert.equal(isConstrained({ deviceMemory: 4 }), false);
    });

    it("reads the pathname of internal targets only", () => {
        assert.equal(internalPathname("/products?sort=newest#top"), "/products");
        assert.equal(internalPathname({ pathname: "/category/x", query: { page: "2" } } as { pathname: string }), "/category/x");
        assert.equal(internalPathname("https://example.com/x"), null);
        assert.equal(internalPathname("//cdn.example.com/x"), null);
        assert.equal(internalPathname("mailto:a@b.c"), null);
        assert.equal(internalPathname("tel:0912"), null);
        assert.equal(internalPathname("#reviews"), null);
    });

    it("never prefetches personal, live or editor routes", () => {
        for (const href of ["/", "/products", "/product/x", "/category/a?brand=b", "/deals", "/cartoons"]) {
            assert.equal(mayPrefetch(href), true, href);
        }
        for (const href of ["/cart", "/cart?tab=next", "/checkout", "/checkout/success", "/account", "/account/orders/1"]) {
            assert.equal(mayPrefetch(href), false, href);
        }
        assert.equal(mayPrefetch("/login?next=%2Faccount"), false);
        assert.equal(mayPrefetch("/__editor"), false);
        assert.equal(mayPrefetch("/?_cmp=frame"), false);
        assert.equal(mayPrefetch({ pathname: "/product/x", query: { _cmp: "frame" } }), false);
        assert.equal(mayPrefetch({ pathname: "/account/lists" }), false);
        assert.equal(mayPrefetch("https://example.com"), false);
    });
});
