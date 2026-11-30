import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import InventoryItem from "#models/inventory_item";
import Media from "#models/media";
import ProductImage from "#models/product_image";
import ProductReview from "#models/product_review";
import ProductTranslation from "#models/product_translation";
import { CacheInvalidation } from "#services/cache_invalidation";
import InventoryService from "#services/inventory_service";
import { runWithTenant } from "#services/tenant_context";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

import { createAdmin, createCategory, createProduct } from "./helpers.js";

/**
 * Write-path cache invalidation (docs/performance.md A1 / A2): busts land AFTER the writing
 * transaction commits (a concurrent miss can no longer refill an entry from pre-commit rows), are
 * dropped on rollback, and every write a shopper can see — stock, reviews, media, taxonomy, the
 * shop's currency — busts the cached storefront payloads that carry it. Each test warms a cached
 * read, changes the database *behind* the cache, and checks which write makes the change visible.
 */

/** An English storefront read (the test client already carries the tenant header). */
function get(client: ApiClient, url: string) {
    return client.get(url).header("Accept-Language", "en");
}

async function names(client: ApiClient, url = "/api/v1/products"): Promise<string[]> {
    const res = await get(client, url);
    return (res.body().data as Array<{ name: string }>).map((row) => row.name);
}

/** Run `work` in a tenant transaction like a request does, committing (or rolling back) at the end. */
async function inTenantTransaction(work: () => Promise<void>, outcome: "commit" | "rollback" = "commit"): Promise<void> {
    const trx = await db.transaction();
    await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(TEST_TENANT_ID)]);
    await runWithTenant(BigInt(TEST_TENANT_ID), trx, work);
    if (outcome === "commit") await trx.commit();
    else await trx.rollback();
}

async function stockRow(productId: bigint | number, quantity: number) {
    return InventoryItem.create({
        productId,
        variationId: null,
        locationId: null,
        stockQuantity: quantity,
        manageStock: true,
        backorders: "no",
        stockStatus: quantity > 0 ? "instock" : "outofstock",
    });
}

test.group("Cache invalidation — after commit", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        return truncate;
    });

    test("a bust inside a transaction also lands after commit, so a refill from pre-commit rows is dropped", async ({
        client,
        assert,
    }) => {
        const product = await createProduct({ fa: { name: "الف" }, en: { name: "Before" } });
        assert.deepEqual(await names(client), ["Before"]);

        await inTenantTransaction(async () => {
            await ProductTranslation.query()
                .where("product_id", String(product.id))
                .where("locale", "en")
                .update({ name: "After" });
            await CacheInvalidation.productChanged(TEST_TENANT_ID, product.id);
            /** A concurrent shopper misses and refills from the committed (old) rows. */
            assert.deepEqual(await names(client), ["Before"]);
        });

        assert.deepEqual(await names(client), ["After"], "the after-commit bust drops the pre-commit refill");
    });

    test("a rolled-back write never runs its after-commit bust", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "الف" }, en: { name: "Kept" } });

        await inTenantTransaction(async () => {
            await CacheInvalidation.productChanged(TEST_TENANT_ID, product.id);
            /** Refill after the immediate delete, then change the row behind the cache. */
            assert.deepEqual(await names(client), ["Kept"]);
            await db.from("product_translations").where("product_id", String(product.id)).where("locale", "en").update({
                name: "Behind",
            });
        }, "rollback");

        assert.deepEqual(await names(client), ["Kept"], "no bust after a rollback: the warm entry stays");
    });

    test("several busts in one transaction coalesce into one after-commit delete", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "الف" }, en: { name: "One" } });
        assert.deepEqual(await names(client), ["One"]);
        let deletes = 0;
        const original = cache.deleteByTag.bind(cache);
        cache.deleteByTag = (async (options: Parameters<typeof cache.deleteByTag>[0]) => {
            deletes += 1;
            return original(options);
        }) as typeof cache.deleteByTag;
        try {
            await inTenantTransaction(async () => {
                await CacheInvalidation.productChanged(TEST_TENANT_ID, product.id);
                await CacheInvalidation.taxonomyChanged(TEST_TENANT_ID);
                await CacheInvalidation.collectionsChanged(TEST_TENANT_ID);
            });
        } finally {
            cache.deleteByTag = original;
        }
        assert.equal(deletes, 4, "three immediate deletes + one coalesced after-commit delete");
    });
});

test.group("Cache invalidation — missing write paths", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        return truncate;
    });

    test("a sale that flips stock status busts the lists; a quantity move above the public band busts nothing", async ({
        client,
        assert,
    }) => {
        const product = await createProduct({ fa: { name: "الف" }, en: { name: "Stocked" } });
        await stockRow(product.id, 20);
        const inventory = new InventoryService();

        const warm = await get(client, "/api/v1/products");
        assert.equal(warm.body().data[0].stock_status, "in_stock");

        /** 20 → 15: above the public "only N left" band, invisible to shoppers. */
        await inTenantTransaction(async () => {
            await inventory.decrement({ productId: product.id }, 5, { kind: "order", id: 1 });
        });
        await db.from("product_translations").where("product_id", String(product.id)).where("locale", "en").update({
            name: "BehindTheCache",
        });
        assert.deepEqual(await names(client), ["Stocked"], "a quantity-only move keeps the list cached");

        /** 15 → 0: sold out, a status flip every list shows. */
        await inTenantTransaction(async () => {
            await inventory.decrement({ productId: product.id }, 15, { kind: "order", id: 2 });
        });
        const after = await get(client, "/api/v1/products");
        assert.equal(after.body().data[0].stock_status, "out_of_stock");
        assert.equal(after.body().data[0].name, "BehindTheCache");
    });

    test("entering the low-stock band refreshes the product detail's public count", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "الف", slug: "low-fa" }, en: { name: "Low", slug: "low-en" } });
        await stockRow(product.id, 8);
        const first = await get(client, "/api/v1/products/low-en");
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        assert.isNull(first.body().data.low_stock_remaining);
        assert.notProperty(first.body().data, "inventory", "exact stock never reaches the public payload");

        await inTenantTransaction(async () => {
            await new InventoryService().decrement({ productId: product.id }, 5, { kind: "order", id: 1 });
        });
        const second = await get(client, "/api/v1/products/low-en");
        second.assertAgainstApiSpec();
        assert.equal(second.body().data.low_stock_remaining, 3);
    });

    test("approving a review refreshes the rating on cached cards", async ({ client, assert }) => {
        const admin = await createAdmin();
        const product = await createProduct({ fa: { name: "الف" }, en: { name: "Rated" } });
        const review = await ProductReview.create({
            productId: product.id,
            reviewerName: "R",
            reviewerEmail: "r@example.com",
            body: "Good",
            rating: 4,
            status: "pending",
        });
        const warm = await get(client, "/api/v1/products");
        assert.equal(warm.body().data[0].review_count, 0);

        const moderated = await client
            .patch(`/api/v1/admin/reviews/${review.id}`)
            .json({ status: "approved" })
            .withGuard("api")
            .loginAs(admin);
        moderated.assertStatus(200);

        const after = await get(client, "/api/v1/products");
        after.assertAgainstApiSpec();
        assert.equal(after.body().data[0].review_count, 1);
        assert.equal(after.body().data[0].rating_average, 4);
    });

    test("a review reply leaves the product caches alone", async ({ client, assert }) => {
        const admin = await createAdmin();
        const product = await createProduct({ fa: { name: "الف" }, en: { name: "Replied" } });
        const review = await ProductReview.create({
            productId: product.id,
            reviewerName: "R",
            reviewerEmail: "r@example.com",
            body: "Good",
            rating: 5,
            status: "approved",
        });
        assert.deepEqual(await names(client), ["Replied"]);
        await db.from("product_translations").where("product_id", String(product.id)).where("locale", "en").update({
            name: "Behind",
        });
        const reply = await client
            .post(`/api/v1/admin/reviews/${review.id}/reply`)
            .json({ body: "Thanks!" })
            .withGuard("api")
            .loginAs(admin);
        reply.assertStatus(200);
        assert.deepEqual(await names(client), ["Replied"]);
    });

    test("editing a media row's alt text refreshes the product detail that embeds it", async ({ client, assert }) => {
        const admin = await createAdmin();
        const product = await createProduct({ fa: { name: "الف", slug: "pic-fa" }, en: { name: "Pic", slug: "pic-en" } });
        const media = new Media();
        media.kind = "image";
        media.url = "https://cdn.example.com/pic.jpg";
        media.mime = "image/jpeg";
        media.filename = "pic.jpg";
        media.alt = "old alt";
        media.sizeBytes = 10;
        media.width = 10;
        media.height = 10;
        media.attributes = {};
        await media.save();
        await ProductImage.create({ productId: product.id, mediaId: media.id, position: 0 });

        const first = await get(client, "/api/v1/products/pic-en");
        assert.equal(first.body().data.images[0].alt, "old alt");

        const patched = await client
            .patch(`/api/v1/admin/media/${media.id}`)
            .withGuard("api")
            .loginAs(admin)
            .json({ alt: "new alt" });
        patched.assertStatus(200);

        const second = await get(client, "/api/v1/products/pic-en");
        assert.equal(second.body().data.images[0].alt, "new alt");
    });

    test("renaming a category refreshes product details that embed its name", async ({ client, assert }) => {
        const admin = await createAdmin();
        const product = await createProduct({ fa: { name: "الف", slug: "cat-p-fa" }, en: { name: "P", slug: "cat-p-en" } });
        const category = await createCategory({ fa: { name: "قدیم" }, en: { name: "Old" }, products: [product] });

        const first = await get(client, "/api/v1/products/cat-p-en");
        assert.equal(first.body().data.categories[0].name, "Old");

        const renamed = await client
            .patch(`/api/v1/admin/categories/${category.id}`)
            .json({ translations: [{ locale: "en", name: "New" }] })
            .withGuard("api")
            .loginAs(admin);
        renamed.assertStatus(200);

        const second = await get(client, "/api/v1/products/cat-p-en");
        assert.equal(second.body().data.categories[0].name, "New");
    });

    test("a product write refreshes a cached collection header's product count", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "الف" }, en: { name: "In" } });
        const other = await createProduct({ fa: { name: "ب" }, en: { name: "Later" } });
        const [coll] = (await db
            .table("collections")
            .insert({ tenant_id: TEST_TENANT_ID, slug: "picks", type: "manual", is_public: true, show_on_home: false })
            .returning("id")) as Array<{ id: number }>;
        await db.table("collection_translations").insert([
            { tenant_id: TEST_TENANT_ID, collection_id: Number(coll.id), locale: "en", title: "Picks" },
            { tenant_id: TEST_TENANT_ID, collection_id: Number(coll.id), locale: "fa", title: "منتخب" },
        ]);
        await db.table("collection_products").insert({
            tenant_id: TEST_TENANT_ID,
            collection_id: Number(coll.id),
            product_id: Number(product.id),
            position: 0,
        });

        const first = await get(client, "/api/v1/collections/picks");
        first.assertStatus(200);
        const before = first.body().data.product_count;

        await db.table("collection_products").insert({
            tenant_id: TEST_TENANT_ID,
            collection_id: Number(coll.id),
            product_id: Number(other.id),
            position: 1,
        });
        await CacheInvalidation.productChanged(TEST_TENANT_ID, other.id);

        const second = await get(client, "/api/v1/collections/picks");
        assert.equal(second.body().data.product_count, before + 1);
    });

    test("a control-plane currency change busts the shop's currency config", async ({ client, assert }) => {
        const tenants = () => db.connection("postgres_admin").from("tenants").where("id", TEST_TENANT_ID);
        const original = ((await tenants().select("currency_code").first()) as { currency_code: string }).currency_code;
        await db.from("settings").where("group_key", "general").where("key", "currency").delete();
        await tenants().update({ currency_code: "IRR" });
        await cache.clear();
        try {
            const first = await client.get("/api/v1/currency");
            first.assertStatus(200);
            assert.equal(first.body().data.base, "IRR");

            await tenants().update({ currency_code: "IRT" });
            assert.equal((await client.get("/api/v1/currency")).body().data.base, "IRR", "warm: still cached");

            await CacheInvalidation.tenantChanged(TEST_TENANT_ID);
            assert.equal((await client.get("/api/v1/currency")).body().data.base, "IRT");
        } finally {
            await tenants().update({ currency_code: original });
        }
    });
});
