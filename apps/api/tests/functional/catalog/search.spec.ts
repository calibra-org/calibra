import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { setSearchEngine } from "#services/search/engine";
import { reindexTenant } from "#services/search/indexer";
import { resetRebuildRequests } from "#services/search/product_search";
import { readyGeneration, resetBreaker } from "#services/search/state";
import { drainSearchSync, resetSearchSync } from "#services/search/sync";
import { forEachTenant } from "#services/tenant_runner";
import { FakeSearchEngine } from "#tests/helpers/search";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

import { createAdmin, createBrand, createCategory, createProduct } from "./helpers.js";

/**
 * Storefront search on Meilisearch (`#services/search/*`), with an in-memory engine standing in for
 * it: per-tenant indexes, relevance order, typo tolerance, after-commit sync, the suggest endpoint,
 * and the Postgres fallback whenever the engine cannot answer. The live-engine twin is
 * `tests/unit/services/search_meili_live.spec.ts` (opt-in).
 */

const OTHER_TENANT_ID = 100_094;
const OTHER_TENANT_SLUG = "search-b";

async function ensureOtherTenant(): Promise<void> {
    const admin = db.connection("postgres_admin");
    const now = DateTime.utc().toSQL()!;
    const plan = await admin.from("plans").where("key", "starter").firstOrFail();
    await admin
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: OTHER_TENANT_SLUG,
            name: "Search B",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .ignore();
}

/** Insert a product row for another tenant directly (the model hooks stamp the test tenant). */
async function createOtherTenantProduct(name: string, slug: string): Promise<number> {
    const admin = db.connection("postgres_admin");
    const [row] = (await admin
        .table("products")
        .insert({
            tenant_id: OTHER_TENANT_ID,
            type: "simple",
            sku: `B-${slug}`,
            status: "publish",
            regular_price: 1_000_000,
        })
        .returning(["id"])) as Array<{ id: number }>;
    for (const locale of ["fa", "en"]) {
        await admin.table("product_translations").insert({
            tenant_id: OTHER_TENANT_ID,
            product_id: row!.id,
            locale,
            name,
            slug: `${slug}-${locale}`,
        });
    }
    return Number(row!.id);
}

async function reindex(engine: FakeSearchEngine, tenantId: number): Promise<void> {
    await forEachTenant(async () => {
        await reindexTenant(engine, BigInt(tenantId));
    }, tenantId);
}

function searchNames(client: ApiClient, q: string, tenant?: string) {
    const req = client.get(`/api/v1/products?search=${encodeURIComponent(q)}`).header("Accept-Language", "en");
    return tenant ? req.header("X-Raayti-Tenant", tenant) : req;
}

function names(body: { data: Array<{ name: string }> }): string[] {
    return body.data.map((row) => row.name);
}

test.group("Storefront search — Meilisearch engine", (group) => {
    let engine: FakeSearchEngine;

    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await ensureOtherTenant();
        await cache.clear();
        engine = new FakeSearchEngine();
        setSearchEngine(engine);
        resetBreaker();
        resetRebuildRequests();
        resetSearchSync();
        return async () => {
            resetSearchSync();
            setSearchEngine(undefined);
            resetBreaker();
            await truncate();
        };
    });

    test("results come from the shop's index, most relevant first, typos forgiven", async ({ client, assert }) => {
        await createProduct({ fa: { name: "کابل شارژ" }, en: { name: "Charging cable" } });
        await createProduct({ fa: { name: "هدفون بی سیم" }, en: { name: "Wireless headphones" } });
        await createProduct({ fa: { name: "هدفون" }, en: { name: "Headphones" } });
        await reindex(engine, TEST_TENANT_ID);

        const res = await searchNames(client, "headphnes");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.sameMembers(names(res.body()), ["Wireless headphones", "Headphones"]);
        assert.isTrue(engine.calls.some((c) => c.method === "searchProductIds" && c.tenantId === String(TEST_TENANT_ID)));

        const persian = await searchNames(client, "هدفون بی سیم");
        assert.deepEqual(names(persian.body())[0], "Wireless headphones", "the closest match leads");
    });

    test("an explicit sort still applies to the search's matches", async ({ client, assert }) => {
        await createProduct({ fa: { name: "هدفون ارزان" }, en: { name: "Cheap headphones" }, regularPrice: 100 });
        await createProduct({ fa: { name: "هدفون گران" }, en: { name: "Pricey headphones" }, regularPrice: 900 });
        await reindex(engine, TEST_TENANT_ID);
        const res = await client.get("/api/v1/products?search=headphones&sort=price_desc").header("Accept-Language", "en");
        res.assertStatus(200);
        assert.deepEqual(names(res.body()), ["Pricey headphones", "Cheap headphones"]);
    });

    test("tenant isolation: each shop's search reaches only its own index and rows", async ({ client, assert }) => {
        await createProduct({ fa: { name: "هدفون آ" }, en: { name: "Headphones A" } });
        const otherId = await createOtherTenantProduct("Headphones B", "headphones-b");
        await reindex(engine, TEST_TENANT_ID);
        await reindex(engine, OTHER_TENANT_ID);

        assert.notInclude(engine.productIds(TEST_TENANT_ID), otherId, "tenant A's index never holds tenant B's product");
        assert.deepEqual(engine.productIds(OTHER_TENANT_ID), [otherId]);

        const fromA = await searchNames(client, "headphones");
        assert.deepEqual(names(fromA.body()), ["Headphones A"]);

        engine.calls.length = 0;
        const fromB = await searchNames(client, "headphones", OTHER_TENANT_SLUG);
        fromB.assertStatus(200);
        assert.deepEqual(names(fromB.body()), ["Headphones B"]);
        assert.deepEqual(
            engine.calls.filter((c) => c.method === "searchProductIds").map((c) => c.tenantId),
            [String(OTHER_TENANT_ID)],
            "a request for shop B queries shop B's index only",
        );

        const suggestB = await client.get("/api/v1/search/suggest?q=headphones").header("X-Raayti-Tenant", OTHER_TENANT_SLUG);
        suggestB.assertStatus(200);
        assert.deepEqual(
            suggestB.body().data.products.map((p: { id: number }) => p.id),
            [otherId],
        );
    });

    test("an admin product edit syncs the document after commit; a draft leaves the index", async ({ client, assert }) => {
        const admin = await createAdmin();
        const product = await createProduct({ fa: { name: "قدیمی" }, en: { name: "Old name" } });
        await reindex(engine, TEST_TENANT_ID);

        (
            await client
                .patch(`/api/v1/admin/products/${product.id}`)
                .loginAs(admin)
                .json({ translations: [{ locale: "en", name: "Renamed speaker", slug: "renamed-speaker" }] })
        ).assertStatus(200);
        await drainSearchSync();
        assert.equal(engine.products.get(String(TEST_TENANT_ID))!.get(Number(product.id))!.name_en, "renamed speaker");

        (await client.patch(`/api/v1/admin/products/${product.id}`).loginAs(admin).json({ status: "draft" })).assertStatus(200);
        await drainSearchSync();
        assert.notInclude(engine.productIds(TEST_TENANT_ID), Number(product.id));
    });

    test("an unbuilt index answers from Postgres and schedules the first build", async ({ client, assert }) => {
        await createProduct({ fa: { name: "اسپیکر" }, en: { name: "Speaker" } });
        assert.isNull(await readyGeneration(BigInt(TEST_TENANT_ID)));

        const first = await searchNames(client, "Speaker");
        first.assertStatus(200);
        assert.deepEqual(names(first.body()), ["Speaker"]);
        assert.isFalse(
            engine.calls.some((c) => c.method === "searchProductIds"),
            "not trusted before the first build",
        );

        await drainSearchSync();
        assert.isNotNull(await readyGeneration(BigInt(TEST_TENANT_ID)), "the rebuild ran and marked the shop ready");
        await searchNames(client, "Speaker");
        assert.isTrue(engine.calls.some((c) => c.method === "searchProductIds"));
    });

    test("an unreachable engine falls back to Postgres, and the breaker stops asking it", async ({ client, assert }) => {
        await createProduct({ fa: { name: "ماوس" }, en: { name: "Mouse" } });
        await reindex(engine, TEST_TENANT_ID);
        engine.fail = true;
        for (let i = 0; i < 3; i += 1) {
            const res = await searchNames(client, "Mouse");
            res.assertStatus(200);
            assert.deepEqual(names(res.body()), ["Mouse"]);
        }
        engine.calls.length = 0;
        const res = await searchNames(client, "Mouse");
        assert.deepEqual(names(res.body()), ["Mouse"]);
        assert.lengthOf(engine.calls, 0, "breaker open: no call reaches the engine");
    });

    test("GET /search/suggest returns products, categories and brands from the index", async ({ client, assert }) => {
        const phone = await createProduct({ fa: { name: "گوشی سامسونگ" }, en: { name: "Samsung phone" } });
        await createCategory({ fa: { name: "گوشی موبایل", slug: "mobile-fa" }, en: { name: "Mobile phones", slug: "mobile" } });
        await createBrand({ fa: { name: "سامسونگ", slug: "samsung-fa" }, en: { name: "Samsung", slug: "samsung" } });
        await reindex(engine, TEST_TENANT_ID);

        const res = await client.get("/api/v1/search/suggest?q=samsung").header("Accept-Language", "en");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.engine, "meilisearch");
        assert.deepEqual(
            data.products.map((p: { id: number }) => p.id),
            [Number(phone.id)],
        );
        assert.deepEqual(data.brands, [{ id: data.brands[0].id, name: "Samsung", slug: "samsung" }]);

        const categories = await client.get("/api/v1/search/suggest?q=گوشي").header("Accept-Language", "fa");
        assert.equal(categories.body().data.categories[0].name, "گوشی موبایل", "Arabic yeh folds to Persian");
    });

    test("a word matches in either script: «آیفون» finds iPhone, samsung finds «سامسونگ»", async ({ client, assert }) => {
        await createProduct({ fa: { name: "گوشی اپل iPhone 16" }, en: { name: "Apple iPhone 16" } });
        await createProduct({ fa: { name: "گوشی سامسونگ گلکسی A55" }, en: { name: "گوشی سامسونگ گلکسی A55" } });
        await createProduct({ fa: { name: "کابل شارژ" }, en: { name: "Charging cable" } });
        await createBrand({ fa: { name: "سامسونگ", slug: "brand-a-fa" }, en: { name: "سامسونگ", slug: "brand-a" } });
        await reindex(engine, TEST_TENANT_ID);

        const iphone = await searchNames(client, "آیفون 16");
        iphone.assertStatus(200);
        iphone.assertAgainstApiSpec();
        assert.deepEqual(names(iphone.body()), ["Apple iPhone 16"]);
        assert.deepEqual(names((await searchNames(client, "ايفون")).body()), ["Apple iPhone 16"], "Arabic yeh, no madda");
        assert.deepEqual(names((await searchNames(client, "samsung galaxy")).body()), ["گوشی سامسونگ گلکسی A55"]);

        const suggest = await client.get("/api/v1/search/suggest?q=samsung").header("Accept-Language", "en");
        suggest.assertStatus(200);
        suggest.assertAgainstApiSpec();
        assert.equal(suggest.body().data.engine, "meilisearch");
        assert.deepEqual(
            suggest.body().data.brands.map((b: { slug: string }) => b.slug),
            ["brand-a"],
        );
    });
});

test.group("Storefront search — Postgres fallback", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        setSearchEngine(null);
        return async () => {
            setSearchEngine(undefined);
            await truncate();
        };
    });

    test("without Meilisearch the listing searches name, slug and sku", async ({ client, assert }) => {
        const product = await createProduct({ fa: { name: "تبلت" }, en: { name: "Tablet", slug: "tab-x1" } });
        const byName = await searchNames(client, "able");
        byName.assertStatus(200);
        assert.deepEqual(names(byName.body()), ["Tablet"]);
        assert.deepEqual(names((await searchNames(client, "tab-x")).body()), ["Tablet"]);
        assert.deepEqual(names((await searchNames(client, product.sku!)).body()), ["Tablet"]);
    });

    test("a `%` or `_` query is literal, not a match-everything wildcard", async ({ client, assert }) => {
        await createProduct({ fa: { name: "تبلت" }, en: { name: "Tablet" } });
        await createProduct({ fa: { name: "تخفیف ۵۰%" }, en: { name: "Half off 50%" } });
        assert.deepEqual(names((await searchNames(client, "%")).body()), ["Half off 50%"]);
        assert.deepEqual(names((await searchNames(client, "_")).body()), []);
    });

    test("GET /search/suggest answers from Postgres with the same shape", async ({ client, assert }) => {
        await createProduct({ fa: { name: "لپ تاپ" }, en: { name: "Laptop" } });
        await createCategory({ fa: { name: "لپ تاپ ها" }, en: { name: "Laptops", slug: "laptops" } });
        const res = await client.get("/api/v1/search/suggest?q=lapt").header("Accept-Language", "en");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.engine, "database");
        assert.deepEqual(
            res.body().data.products.map((p: { name: string }) => p.name),
            ["Laptop"],
        );
        assert.deepEqual(
            res.body().data.categories.map((c: { slug: string }) => c.slug),
            ["laptops"],
        );
    });

    test("a word matches in either script: «آیفون» finds iPhone, samsung finds «سامسونگ»", async ({ client, assert }) => {
        await createProduct({ fa: { name: "گوشی اپل iPhone 16" }, en: { name: "Apple iPhone 16" } });
        await createProduct({ fa: { name: "گوشی سامسونگ گلکسی A55" }, en: { name: "گوشی سامسونگ گلکسی A55" } });
        await createProduct({ fa: { name: "کابل شارژ" }, en: { name: "Charging cable" } });
        await createCategory({ fa: { name: "هدفون" }, en: { name: "هدفون", slug: "headphones-en" } });

        const iphone = await searchNames(client, "آیفون 16");
        iphone.assertStatus(200);
        iphone.assertAgainstApiSpec();
        assert.deepEqual(names(iphone.body()), ["Apple iPhone 16"]);
        assert.deepEqual(names((await searchNames(client, "ايفون")).body()), ["Apple iPhone 16"], "Arabic yeh, no madda");
        assert.deepEqual(names((await searchNames(client, "Samsung Galaxy")).body()), ["گوشی سامسونگ گلکسی A55"]);
        assert.deepEqual(names((await searchNames(client, "آیفون پرومکس")).body()), [], "every word must still match");

        const suggest = await client.get("/api/v1/search/suggest?q=headphones").header("Accept-Language", "en");
        suggest.assertStatus(200);
        suggest.assertAgainstApiSpec();
        assert.equal(suggest.body().data.engine, "database");
        assert.deepEqual(
            suggest.body().data.categories.map((c: { slug: string }) => c.slug),
            ["headphones-en"],
        );
    });

    test("a one-letter query returns empty lists", async ({ client, assert }) => {
        const res = await client.get("/api/v1/search/suggest?q=a");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data, { engine: "none", products: [], categories: [], brands: [] });
    });
});
