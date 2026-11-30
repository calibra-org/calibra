import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    QUIET_REFRESH_AFTER_MS,
    STALE_DYNAMIC_MS,
    STALE_STATIC_MS,
    TRAVERSAL_REFRESH_AFTER_MS,
    clearFreshness,
    freshnessKey,
    freshnessOf,
    isLivePath,
    markFresh,
    revisitAction,
} from "#/lib/client/router-freshness";

const T = 1_000_000;

describe("revisitAction", () => {
    const shown = (ageMs: number, keepMs: number, extra: { traversal?: boolean; live?: boolean } = {}) =>
        revisitAction({
            entry: { at: T, keepMs },
            now: T + ageMs,
            traversal: extra.traversal ?? false,
            live: extra.live ?? false,
        });

    it("treats an unknown URL as a fresh server render", () => {
        assert.equal(revisitAction({ entry: undefined, now: T, traversal: false, live: false }), "fresh");
        assert.equal(revisitAction({ entry: undefined, now: T, traversal: true, live: true }), "fresh");
    });

    it("keeps a cached page up to a minute old and refreshes an older one quietly", () => {
        assert.equal(shown(10_000, STALE_DYNAMIC_MS), "cached");
        assert.equal(shown(QUIET_REFRESH_AFTER_MS, STALE_STATIC_MS), "cached");
        assert.equal(shown(QUIET_REFRESH_AFTER_MS + 1, STALE_STATIC_MS), "refresh");
    });

    it("knows the router dropped an entry past its stale time (the server rendered it)", () => {
        assert.equal(shown(STALE_DYNAMIC_MS, STALE_DYNAMIC_MS), "fresh");
        assert.equal(shown(STALE_STATIC_MS + 1, STALE_STATIC_MS), "fresh");
    });

    it("refreshes a back / forward restore only past the 5-minute safety TTL, whatever the router kept", () => {
        assert.equal(shown(10 * 60_000, STALE_DYNAMIC_MS, { traversal: true }), "refresh");
        assert.equal(shown(TRAVERSAL_REFRESH_AFTER_MS + 1, STALE_STATIC_MS, { traversal: true }), "refresh");
        assert.equal(shown(2 * 60_000, STALE_DYNAMIC_MS, { traversal: true }), "cached");
        assert.equal(shown(5_000, STALE_DYNAMIC_MS, { traversal: true }), "cached");
    });

    it("refreshes live pages on every cached revisit", () => {
        assert.equal(shown(1, STALE_DYNAMIC_MS, { live: true }), "refresh");
        assert.equal(shown(0, STALE_DYNAMIC_MS, { live: true }), "cached");
        assert.equal(shown(STALE_DYNAMIC_MS, STALE_DYNAMIC_MS, { live: true }), "fresh");
    });
});

describe("freshness ledger", () => {
    it("keeps the longer horizon when a navigation render follows a full prefetch", () => {
        markFresh("/ledger-a", STALE_STATIC_MS, T);
        markFresh("/ledger-a", STALE_DYNAMIC_MS, T + 100_000);
        const entry = freshnessOf("/ledger-a");
        assert.equal(entry?.at, T + 100_000);
        assert.equal((entry?.at ?? 0) + (entry?.keepMs ?? 0), T + STALE_STATIC_MS);
    });

    it("forgets every URL when the router cache is dropped", () => {
        markFresh("/ledger-b", STALE_STATIC_MS, T);
        clearFreshness();
        assert.equal(freshnessOf("/ledger-b"), undefined);
    });

    it("keys URLs by pathname and search, as the browser sends them", () => {
        assert.equal(freshnessKey("https://shop.example/en/products?sort=new#x"), "/en/products?sort=new");
        assert.equal(freshnessKey("/category/%DA%AF"), "/category/%DA%AF");
    });

    it("matches live paths under either locale", () => {
        for (const path of ["/cart", "/en/cart", "/checkout/success", "/account/orders/1", "/en/login"])
            assert.equal(isLivePath(path), true, path);
        for (const path of ["/", "/en", "/products", "/en/product/cart-holder", "/cartography"])
            assert.equal(isLivePath(path), false, path);
    });
});
