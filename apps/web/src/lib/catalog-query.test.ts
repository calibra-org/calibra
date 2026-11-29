import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { catalogHref, hasActiveFilters, readCatalogParams, toProductQuery } from "#/lib/catalog-query";
import { FALLBACK_MONEY_CONFIG } from "#/lib/format";

describe("readCatalogParams", () => {
    it("keeps known keys, drops blanks and takes the first of repeated values", () => {
        assert.deepEqual(readCatalogParams({ q: " phone ", brand: "", sort: ["newest", "x"], junk: "1" }), {
            q: "phone",
            sort: "newest",
        });
    });
});

describe("toProductQuery", () => {
    it("maps URL state onto the documented API query", () => {
        const query = toProductQuery(
            {
                q: "tv",
                min: "۱۰۰٬۰۰۰",
                max: "500000",
                in_stock: "1",
                on_sale: "1",
                attr: "color:color-red",
                sort: "price_asc",
                page: "3",
            },
            FALLBACK_MONEY_CONFIG,
        );
        assert.deepEqual(query, {
            page: 3,
            limit: 24,
            search: "tv",
            min_price: 1_000_000,
            max_price: 5_000_000,
            stock_status: "in_stock",
            on_sale: true,
            attribute: "color",
            attribute_term: "color-red",
            sort: "price_asc",
        });
    });

    it("ignores an unknown sort and a bad page", () => {
        const query = toProductQuery({ sort: "cheapest", page: "-2" }, FALLBACK_MONEY_CONFIG);
        assert.equal("sort" in query, false);
        assert.equal(query.page, 1);
    });
});

describe("catalogHref", () => {
    it("changes one param and resets pagination", () => {
        assert.equal(catalogHref("/products", { brand: "a", page: "4" }, { sort: "newest" }), "/products?brand=a&sort=newest");
    });

    it("removes a param with null and keeps an explicit page", () => {
        assert.equal(catalogHref("/products", { brand: "a" }, { brand: null, page: "2" }), "/products?page=2");
    });
});

describe("hasActiveFilters", () => {
    it("ignores sort and paging", () => {
        assert.equal(hasActiveFilters({ sort: "newest", page: "2" }), false);
        assert.equal(hasActiveFilters({ on_sale: "1" }), true);
    });
});
