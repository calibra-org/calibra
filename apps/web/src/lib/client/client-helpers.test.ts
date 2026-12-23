import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cardRating, toCardProduct } from "#/lib/client/card-product";
import { countdownFields, remainingTime, soonestSaleEnd, toEpochMs } from "#/lib/client/countdown";
import { canonicalQuery, keys } from "#/lib/client/keys";
import { parseRecentSearches, pushRecentSearch, RECENT_SEARCHES_MAX } from "#/lib/client/recent-searches";
import { toShopSession } from "#/lib/client/session";

const NOW = Date.parse("2026-11-30T12:00:00Z");

describe("query keys", () => {
    it("canonicalizes query order, drops blanks and page", () => {
        assert.equal(canonicalQuery({ sort: "newest", brand: "x", page: "3", q: "" }), "brand=x&sort=newest");
        assert.deepEqual(keys.products.list({ b: "2", a: "1" }, "fa"), keys.products.list({ a: "1", b: "2", page: "9" }, "fa"));
    });

    it("keys an infinite list by its start page", () => {
        assert.notDeepEqual(keys.products.infinite({ a: "1" }, "fa", 1), keys.products.infinite({ a: "1" }, "fa", 2));
        assert.deepEqual(keys.products.infinite({ a: "1", page: "2" }, "fa", 2), keys.products.infinite({ a: "1" }, "fa", 2));
        assert.deepEqual(keys.products.infinite({}, "fa", 1).slice(0, 1), keys.products.all);
    });

    it("separates locales and normalizes suggestion queries", () => {
        assert.notDeepEqual(keys.products.list({}, "fa"), keys.products.list({}, "en"));
        assert.deepEqual(keys.suggest("  Phone ", "fa"), keys.suggest("phone", "fa"));
    });

    it("encodes values so separators cannot collide", () => {
        assert.notEqual(canonicalQuery({ a: "1&b=2" }), canonicalQuery({ a: "1", b: "2" }));
    });
});

describe("recent searches", () => {
    it("pushes to the front, dedupes case-insensitively, trims and caps", () => {
        assert.deepEqual(pushRecentSearch(["laptop", "Phone"], "  phone  "), ["phone", "laptop"]);
        assert.deepEqual(pushRecentSearch(["a"], "   "), ["a"]);
        assert.deepEqual(pushRecentSearch([], "a   b"), ["a b"]);
        const full = Array.from({ length: RECENT_SEARCHES_MAX }, (_, i) => `q${i}`);
        const next = pushRecentSearch(full, "new");
        assert.equal(next.length, RECENT_SEARCHES_MAX);
        assert.equal(next[0], "new");
        assert.equal(next.includes(`q${RECENT_SEARCHES_MAX - 1}`), false);
    });

    it("parses storage defensively", () => {
        assert.deepEqual(parseRecentSearches(null), []);
        assert.deepEqual(parseRecentSearches("{oops"), []);
        assert.deepEqual(parseRecentSearches('{"a":1}'), []);
        assert.deepEqual(parseRecentSearches('["a", 3, "", "b"]'), ["a", "b"]);
    });
});

describe("countdown math", () => {
    it("splits the remaining time", () => {
        const end = NOW + ((26 * 60 + 3) * 60 + 9) * 1000;
        assert.deepEqual(remainingTime(end, NOW), { totalMs: end - NOW, days: 1, hours: 2, minutes: 3, seconds: 9 });
        assert.deepEqual(countdownFields(remainingTime(end, NOW)!), { days: 1, hh: "02", mm: "03", ss: "09" });
    });

    it("is null once expired or invalid", () => {
        assert.equal(remainingTime(NOW, NOW), null);
        assert.equal(remainingTime(NOW - 1, NOW), null);
        assert.equal(remainingTime("not a date", NOW), null);
        assert.equal(remainingTime(null, NOW), null);
        assert.equal(toEpochMs(""), null);
    });

    it("picks the soonest future end among products really on sale", () => {
        const soon = new Date(NOW + 60_000).toISOString();
        const later = new Date(NOW + 3_600_000).toISOString();
        const past = new Date(NOW - 1).toISOString();
        const products = [
            { on_sale: true, sale_ends_at: later },
            { on_sale: false, sale_ends_at: soon },
            { on_sale: true, sale_ends_at: past },
            { on_sale: true, sale_ends_at: null },
        ];
        assert.equal(soonestSaleEnd(products, NOW), later);
        assert.equal(soonestSaleEnd([{ on_sale: true, sale_ends_at: soon }, ...products], NOW), soon);
        assert.equal(soonestSaleEnd([], NOW), null);
    });
});

describe("card products", () => {
    const product = {
        id: 7,
        type: "simple",
        status: "publish",
        catalog_visibility: "visible",
        featured: false,
        virtual: false,
        downloadable: false,
        on_sale: true,
        tax_status: "taxable",
        sold_individually: false,
        reviews_allowed: true,
        menu_order: 0,
        locale: "fa",
        name: "Phone",
        slug: "phone",
        regular_price: 1000,
        sale_price: 900,
        effective_price: 900,
        sale_ends_at: null,
        featured_image_url: null,
        gallery_image_urls: ["a", "b"],
        short_description: "long text",
        stock_status: "in_stock",
    } as const;

    it("trims to card fields and keeps the API's prices as-is", () => {
        const card = toCardProduct(product as never);
        assert.equal(card.effective_price, 900);
        assert.equal("gallery_image_urls" in card, false);
        assert.equal("short_description" in card, false);
        assert.equal("rating_average" in card, false);
        assert.equal(toCardProduct({ ...product, rating_average: 4.25, review_count: 3 } as never).rating_average, 4.25);
    });

    it("carries the sample mark only for a sample", () => {
        assert.equal(toCardProduct({ ...product, is_sample: true } as never).is_sample, true);
        assert.equal("is_sample" in toCardProduct({ ...product, is_sample: false } as never), false);
    });

    it("shows a rating only when there are reviews", () => {
        assert.deepEqual(cardRating({ rating_average: 4.25, review_count: 3 }), { average: 4.3, count: 3 });
        assert.equal(cardRating({ rating_average: 4, review_count: 0 }), null);
        assert.equal(cardRating({ rating_average: null, review_count: 2 }), null);
        assert.equal(cardRating({}), null);
    });
});

describe("toShopSession", () => {
    it("builds a display name from the customer, null for guests", () => {
        assert.equal(toShopSession(null), null);
        assert.deepEqual(toShopSession({ customer: { first_name: " Sara ", last_name: "Ahmadi", phone: "0912" } }), {
            name: "Sara Ahmadi",
            firstName: "Sara",
            lastName: "Ahmadi",
            phone: "0912",
        });
        assert.deepEqual(toShopSession({ customer: null }), { name: null, firstName: "", lastName: "", phone: null });
    });
});
