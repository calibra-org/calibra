import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import ProductReview from "#models/product_review";
import { CacheInvalidation } from "#services/cache_invalidation";
import { restampDriftedListingPrices } from "#services/catalog/listing_prices";
import { createDeal } from "#tests/helpers/deals";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

import { createAttributeWithTerm, createCategory, createProduct } from "./helpers.js";

/**
 * The listing performance work (docs/performance.md A3–A9): the facets endpoint, the slim card
 * projection, attributes with their terms in one call, the trigger-maintained sort keys
 * (`current_price`, `review_count`) and the lazy tenant transaction on cache hits.
 */

function get(client: ApiClient, url: string) {
    return client.get(url).header("Accept-Language", "en");
}

async function currentPrice(productId: bigint | number): Promise<number | null> {
    const row = (await db.from("products").where("id", String(productId)).select("current_price").first()) as {
        current_price: string | number | null;
    };
    return row.current_price === null ? null : Number(row.current_price);
}

test.group("Listing performance", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        return truncate;
    });

    test("GET /products/facets — price span and count over the filters, ignoring the price filters themselves", async ({
        client,
        assert,
    }) => {
        const cheap = await createProduct({ fa: { name: "الف" }, en: { name: "Cheap" }, regularPrice: 100_000 });
        const dear = await createProduct({ fa: { name: "ب" }, en: { name: "Dear" }, regularPrice: 900_000 });
        await createProduct({ fa: { name: "ج" }, en: { name: "Elsewhere" }, regularPrice: 5_000_000 });
        await createCategory({ fa: { name: "د" }, en: { name: "Picked", slug: "picked" }, products: [cheap, dear] });

        const res = await get(client, "/api/v1/products/facets?category=picked&min_price=500000");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data, { total: 2, price: { min: 100_000, max: 900_000 } });

        const none = await get(client, "/api/v1/products/facets?category=missing");
        none.assertStatus(200);
        none.assertAgainstApiSpec();
        assert.deepEqual(none.body().data, { total: 0, price: null });
    });

    test("GET /products/facets — cached, and busted by a product write", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "الف" }, en: { name: "One" }, regularPrice: 100_000 });
        assert.equal((await get(client, "/api/v1/products/facets")).body().data.price.max, 100_000);

        await db.from("products").where("id", String(product.id)).update({ regular_price: 300_000 });
        assert.equal((await get(client, "/api/v1/products/facets")).body().data.price.max, 100_000, "warm hit");

        await CacheInvalidation.productChanged(TEST_TENANT_ID, product.id);
        assert.equal((await get(client, "/api/v1/products/facets")).body().data.price.max, 300_000);
    });

    test("GET /products?fields=card — the slim card projection", async ({ client, assert }) => {
        await createProduct({ fa: { name: "الف" }, en: { name: "Card" }, regularPrice: 200_000 });
        const res = await get(client, "/api/v1/products?fields=card");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const card = res.body().data[0];
        assert.equal(card.name, "Card");
        assert.equal(card.effective_price, 200_000);
        assert.equal(card.review_count, 0);
        for (const field of ["sku", "gtin", "weight_grams", "short_description", "gallery_image_urls", "tax_class_id"]) {
            assert.notProperty(card, field);
        }

        const full = await get(client, "/api/v1/products");
        assert.property(full.body().data[0], "sku", "the default payload is unchanged");
    });

    test("GET /attributes?include=terms — every attribute with its terms in one call", async ({ client, assert }) => {
        await createAttributeWithTerm({
            code: "color",
            attrFa: "رنگ",
            attrEn: "Color",
            term: { fa: "قرمز", en: "Red", slug: "red" },
        });
        const res = await get(client, "/api/v1/attributes?include=terms");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data[0].name, "Color");
        assert.deepEqual(
            res.body().data[0].terms.map((term: { name: string }) => term.name),
            ["Red"],
        );

        const plain = await get(client, "/api/v1/attributes");
        assert.notProperty(plain.body().data[0], "terms");

        const missing = await get(client, "/api/v1/attributes/999999/terms");
        missing.assertStatus(404);
    });

    test("current_price follows price, sale and deal writes, and the price sort and filters use it", async ({
        client,
        assert,
    }) => {
        const a = await createProduct({ fa: { name: "الف" }, en: { name: "A" }, regularPrice: 500_000 });
        const b = await createProduct({ fa: { name: "ب" }, en: { name: "B" }, regularPrice: 300_000 });
        assert.equal(await currentPrice(a.id), 500_000);

        await db.from("products").where("id", String(a.id)).update({ sale_price: 400_000 });
        assert.equal(await currentPrice(a.id), 400_000, "a live sale price");

        const deal = await createDeal(a, { dealPrice: 100_000 });
        assert.equal(await currentPrice(a.id), 100_000, "a live deal wins");

        const sorted = await get(client, "/api/v1/products?sort=price_asc");
        assert.deepEqual(
            sorted.body().data.map((row: { name: string }) => row.name),
            ["A", "B"],
        );
        const filtered = await get(client, "/api/v1/products?max_price=200000");
        assert.deepEqual(
            filtered.body().data.map((row: { name: string }) => row.name),
            ["A"],
        );

        await deal.delete();
        assert.equal(await currentPrice(a.id), 400_000, "the deal's removal restamps the price");
        assert.equal(await currentPrice(b.id), 300_000);
    });

    test("the listing-prices sweep re-stamps prices a time boundary moved, and only those", async ({ assert }) => {
        const timed = await createProduct({ fa: { name: "الف" }, en: { name: "Timed" }, regularPrice: 500_000 });
        const plain = await createProduct({ fa: { name: "ب" }, en: { name: "Plain" }, regularPrice: 300_000 });
        await db
            .from("products")
            .where("id", String(timed.id))
            .update({ sale_price: 200_000, sale_ends_at: DateTime.utc().plus({ days: 1 }).toSQL() });
        assert.equal(await currentPrice(timed.id), 200_000);

        /** The sale window closes on its own: the stored price is now stale until the sweep. */
        await db.rawQuery("ALTER TABLE products DISABLE TRIGGER products_current_price");
        try {
            await db
                .from("products")
                .where("id", String(timed.id))
                .update({ sale_ends_at: DateTime.utc().minus({ minutes: 1 }).toSQL() });
        } finally {
            await db.rawQuery("ALTER TABLE products ENABLE TRIGGER products_current_price");
        }
        assert.equal(await currentPrice(timed.id), 200_000);

        const counts = await restampDriftedListingPrices();
        assert.equal(counts.get(TEST_TENANT_ID), 1);
        assert.equal(await currentPrice(timed.id), 500_000);
        assert.equal(await currentPrice(plain.id), 300_000);
    });

    test("review_count / rating_average follow approved reviews, and popularity sorts by them", async ({ client, assert }) => {
        const quiet = await createProduct({ fa: { name: "الف" }, en: { name: "Quiet" } });
        const loved = await createProduct({ fa: { name: "ب" }, en: { name: "Loved" } });
        const review = (productId: bigint | number, rating: number, status: "approved" | "pending") =>
            ProductReview.create({
                tenantId: TEST_TENANT_ID,
                productId,
                reviewerName: "R",
                reviewerEmail: "r@x.test",
                body: "b",
                rating,
                status,
            });
        await review(loved.id, 5, "approved");
        await review(loved.id, 4, "approved");
        const pending = await review(quiet.id, 1, "pending");

        const res = await get(client, "/api/v1/products?sort=popularity");
        res.assertAgainstApiSpec();
        const rows = res.body().data as Array<{ name: string; review_count: number; rating_average: number | null }>;
        assert.deepEqual(
            rows.map((row) => row.name),
            ["Loved", "Quiet"],
        );
        assert.equal(rows[0].review_count, 2);
        assert.equal(rows[0].rating_average, 4.5);
        assert.equal(rows[1].review_count, 0);
        assert.isNull(rows[1].rating_average);

        pending.status = "approved";
        await pending.save();
        const after = await get(client, "/api/v1/products?sort=popularity");
        const quietRow = (after.body().data as Array<{ name: string; review_count: number }>).find((row) => row.name === "Quiet");
        assert.equal(quietRow?.review_count, 1, "the model hook busted the cached list");
    });
});

test.group("Lazy tenant transaction", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        return truncate;
    });

    test("a public catalog read opens the tenant transaction on a miss only", async ({ client, assert }) => {
        await createProduct({ fa: { name: "الف", slug: "lazy-fa" }, en: { name: "Lazy", slug: "lazy-en" } });

        const cold = await get(client, "/api/v1/products");
        cold.assertStatus(200);
        assert.equal(cold.header("x-raayti-cache"), "miss");
        assert.include(cold.header("server-timing"), "db;desc=trx");

        const warm = await get(client, "/api/v1/products");
        warm.assertStatus(200);
        warm.assertAgainstApiSpec();
        assert.equal(warm.header("x-raayti-cache"), "hit");
        assert.include(warm.header("server-timing"), "db;desc=none");

        await get(client, "/api/v1/products/lazy-en");
        const detail = await get(client, "/api/v1/products/lazy-en");
        detail.assertStatus(200);
        assert.equal(detail.body().data.name, "Lazy");
        assert.include(detail.header("server-timing"), "db;desc=none", "slug and detail both come from the cache");
    });

    test("unknown slugs, searches and signed-in reads still work", async ({ client, assert }) => {
        await createProduct({ fa: { name: "الف" }, en: { name: "Findable" } });

        const missing = await get(client, "/api/v1/products/nope");
        missing.assertStatus(404);
        const missingAgain = await get(client, "/api/v1/products/nope");
        missingAgain.assertStatus(404);

        const search = await get(client, "/api/v1/products?search=Find");
        search.assertStatus(200);
        assert.equal(search.body().data[0].name, "Findable");
        assert.include(search.header("server-timing"), "db;desc=trx");

        const signedIn = await get(client, "/api/v1/products").header("Authorization", "Bearer not-a-token");
        signedIn.assertStatus(200);
        assert.include(signedIn.header("server-timing"), "db;desc=trx", "a bearer keeps the eager transaction");
    });

    test("an unknown content page id is a 404 from the cached index, with no page query", async ({ client, assert }) => {
        (await get(client, "/api/v1/storefront/pages/index")).assertStatus(200);
        const missing = await get(client, "/api/v1/storefront/pages/12345");
        missing.assertStatus(404);
        assert.include(missing.header("server-timing"), "db;desc=none", "the cached index answers; nothing is queried");
    });

    test("an unknown post, archive or past-end page is a 404 from the cached posts index, with no query", async ({
        client,
        assert,
    }) => {
        (await get(client, "/api/v1/storefront/posts/index")).assertStatus(200);
        for (const url of [
            "/api/v1/storefront/posts/12345",
            "/api/v1/storefront/posts/categories/12345",
            "/api/v1/storefront/posts/tags/12345",
            "/api/v1/storefront/posts?page=2",
            "/api/v1/storefront/posts?category=12345",
            "/api/v1/storefront/posts?pinned=true&page=6",
        ]) {
            const missing = await get(client, url);
            missing.assertStatus(404);
            assert.include(missing.header("server-timing"), "db;desc=none", url);
        }
    });

    test("categories, attribute terms and storefront reads serve from the cache without a transaction", async ({
        client,
        assert,
    }) => {
        await createCategory({ fa: { name: "د" }, en: { name: "Cat", slug: "cat" } });
        const { attribute } = await createAttributeWithTerm({
            code: "size",
            attrFa: "سایز",
            attrEn: "Size",
            term: { fa: "بزرگ", en: "Large", slug: "l" },
        });
        for (const url of [
            "/api/v1/categories?tree=1",
            "/api/v1/categories/cat",
            `/api/v1/attributes/${attribute.id}/terms`,
            "/api/v1/currency",
            "/api/v1/storefront/tenant",
            "/api/v1/storefront/deals",
            "/api/v1/storefront/home-collections",
            "/api/v1/storefront/pages/index",
            "/api/v1/storefront/pages/sitemap",
            "/api/v1/storefront/posts/index",
            "/api/v1/storefront/posts",
            "/api/v1/storefront/posts/categories",
            "/api/v1/storefront/posts/sitemap",
            "/api/v1/storefront/posts/feed",
        ]) {
            const cold = await get(client, url);
            cold.assertStatus(200);
            const warm = await get(client, url);
            warm.assertStatus(200);
            assert.deepEqual(warm.body(), cold.body(), url);
            assert.include(warm.header("server-timing"), "db;desc=none", url);
        }
    });
});
