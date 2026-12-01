import { QueryClient } from "@tanstack/react-query";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { needsServerRefresh } from "#/actions/render-policy";
import { bffUrl } from "#/lib/client/bff-url";
import {
    cartQueryEnabled,
    changedSeedParts,
    DEFAULT_GC_MS,
    DEFAULT_STALE_MS,
    HIDDEN_REFETCH_MS,
    queryGcMs,
    seedPrints,
    shouldOpenCart,
    shouldRefetchAfterHidden,
} from "#/lib/client/query-policy";

const NOW = Date.parse("2026-11-30T12:00:00Z");
const cart = { id: 7, items: [{ id: 1, quantity: 2 }] };

describe("query defaults", () => {
    it("keeps reads fresh for a minute and unused entries for half an hour", () => {
        assert.equal(DEFAULT_STALE_MS, 60_000);
        assert.equal(DEFAULT_GC_MS, 30 * 60_000);
    });

    it("never schedules a collection timer for a server render's queries (verification finding 1: memory leak)", async () => {
        assert.equal(queryGcMs(false), DEFAULT_GC_MS);
        const timers = () => process.getActiveResourcesInfo().filter((kind) => kind === "Timeout").length;
        const before = timers();
        const client = new QueryClient({ defaultOptions: { queries: { gcTime: queryGcMs(true), retry: false } } });
        for (let i = 0; i < 3; i += 1) await client.prefetchQuery({ queryKey: ["render", i], queryFn: () => i });
        assert.equal(timers(), before, "no timer outlives the render");
        const leaky = new QueryClient({ defaultOptions: { queries: { gcTime: DEFAULT_GC_MS, retry: false } } });
        await leaky.prefetchQuery({ queryKey: ["render"], queryFn: () => 1 });
        assert.ok(timers() > before, "the browser setting does schedule one (what leaked on the server)");
        leaky.clear();
    });
});

describe("cart refetch after the tab was hidden", () => {
    it("re-reads only after five minutes or more away", () => {
        assert.equal(shouldRefetchAfterHidden(NOW - HIDDEN_REFETCH_MS, NOW), true);
        assert.equal(shouldRefetchAfterHidden(NOW - 6 * 60_000, NOW), true);
        assert.equal(shouldRefetchAfterHidden(NOW - HIDDEN_REFETCH_MS + 1, NOW), false);
        assert.equal(shouldRefetchAfterHidden(NOW - 60_000, NOW), false);
    });

    it("never re-reads when the tab was not seen hidden", () => {
        assert.equal(shouldRefetchAfterHidden(null, NOW), false);
    });
});

describe("session seed", () => {
    const seed = { cart, favorites: [3, 4], session: { name: "Sara", phone: "09120000000" } };

    it("writes every part on the first hydration", () => {
        assert.deepEqual(changedSeedParts(null, seedPrints(seed)), ["cart", "favorites", "session"]);
    });

    it("writes nothing when the server repeats itself (a newer mutation result survives)", () => {
        assert.deepEqual(changedSeedParts(seedPrints(seed), seedPrints({ ...seed, favorites: [3, 4] })), []);
    });

    it("writes only the parts whose server value changed (sign-in merges a cart and adds a session)", () => {
        const guest = seedPrints({ cart: null, favorites: null, session: null });
        assert.deepEqual(changedSeedParts(guest, seedPrints(seed)), ["cart", "favorites", "session"]);
        assert.deepEqual(changedSeedParts(seedPrints(seed), seedPrints({ ...seed, cart: { ...cart, items: [] } })), ["cart"]);
    });

    it("tells a guest apart from a signed-in shopper with no favourites", () => {
        assert.notEqual(seedPrints({ ...seed, favorites: null }).favorites, seedPrints({ ...seed, favorites: [] }).favorites);
    });
});

describe("server re-render after a write", () => {
    it("skips templates that read personal state from the client cache", () => {
        assert.equal(needsServerRefresh("bazaar"), false);
    });

    it("keeps it for server-rendered templates and anything unknown or missing", () => {
        assert.equal(needsServerRefresh("default"), true);
        assert.equal(needsServerRefresh("something-new"), true);
        assert.equal(needsServerRefresh(""), true);
        assert.equal(needsServerRefresh(null), true);
        assert.equal(needsServerRefresh(undefined), true);
    });
});

describe("route handler URLs", () => {
    it("carry the locale and extra params as a query string", () => {
        assert.equal(bffUrl("/api/cart", "en"), "/api/cart?locale=en");
        assert.equal(bffUrl("/api/products", "fa", { ids: "3,1" }), "/api/products?ids=3%2C1&locale=fa");
    });

    it("never let a param override the locale", () => {
        assert.equal(bffUrl("/api/cart", "fa", { locale: "en" }), "/api/cart?locale=fa");
    });
});

describe("cart query before the session seed lands", () => {
    it("stays idle until a value is in the cache", () => {
        assert.equal(cartQueryEnabled(undefined), false);
        assert.equal(cartQueryEnabled(0), false);
        assert.equal(cartQueryEnabled(NOW), true);
    });
});

describe("first add-to-cart (verification finding 4)", () => {
    it("opens the cart through the route handler only when the browser is known to have none", () => {
        assert.equal(shouldOpenCart(null), true);
        assert.equal(shouldOpenCart(undefined), false);
        assert.equal(shouldOpenCart(cart), false);
    });
});
