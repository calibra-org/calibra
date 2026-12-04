import cache from "@adonisjs/cache/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { CacheInvalidation } from "#services/cache_invalidation";
import { NEIGHBOR_KIND, NEIGHBOR_SOURCE, type NeighborKind, type NeighborSource } from "#services/recs/blend";
import { clearRecsFixtures, createShopProduct, ensureOtherTenant, inTenant, OTHER_TENANT_ID } from "#tests/helpers/recs";
import { recordStatements } from "#tests/helpers/statements";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

/**
 * The product page's recommendation lists in the storefront detail payload (`GET /products/{slug}`
 * → `recs`, `docs/recommendations.md` §3.4 W1–W3, §6.7): the stored lists through the re-ranker and
 * their fallbacks, cached with the detail and busted by the nightly run's `recs:product:{id}` tag.
 */

const admin = () => db.connection("postgres_admin");

/** Store one product's list of one kind, as the nightly run leaves it. */
async function storeList(
    productId: number,
    kind: NeighborKind,
    ids: number[],
    source: NeighborSource,
    tenantId = TEST_TENANT_ID,
) {
    await admin()
        .table("product_neighbors")
        .insert({
            tenant_id: tenantId,
            product_id: productId,
            kind: NEIGHBOR_KIND[kind],
            neighbor_ids: ids,
            scores: ids.map((_, index) => 1 - index / 30),
            sources: ids.map(() => NEIGHBOR_SOURCE[source]),
            support: 10,
            computed_at: new Date(),
        })
        .onConflict(["tenant_id", "product_id", "kind"])
        .merge();
}

async function category(productIds: number[], tenantId = TEST_TENANT_ID): Promise<number> {
    const [row] = (await admin().table("product_categories").insert({ tenant_id: tenantId }).returning("id")) as Array<{
        id: number;
    }>;
    const id = Number(row!.id);
    await admin()
        .table("product_category_links")
        .insert(productIds.map((productId) => ({ tenant_id: tenantId, product_id: productId, category_id: id })));
    return id;
}

async function products(count: number, tenantId = TEST_TENANT_ID): Promise<number[]> {
    const ids: number[] = [];
    for (let i = 0; i < count; i += 1) ids.push(await createShopProduct(tenantId, { regularPrice: 1_000_000 + i * 50_000 }));
    return ids;
}

async function anchor(slug: string): Promise<number> {
    return createShopProduct(TEST_TENANT_ID, { regularPrice: 2_000_000, slug });
}

test.group("Recs — product page lists in the detail payload (W1–W3)", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await clearRecsFixtures();
        await ensureOtherTenant();
        await admin().from("product_categories").whereIn("tenant_id", [TEST_TENANT_ID, OTHER_TENANT_ID]).delete();
        await cache.clear();
        return async () => {
            await admin().from("product_categories").whereIn("tenant_id", [TEST_TENANT_ID, OTHER_TENANT_ID]).delete();
            await cleanup();
        };
    });

    test("the stored lists arrive with their kind, source and per-item sources", async ({ client, assert }) => {
        const main = await anchor("recs-anchor-a");
        const similar = await products(6);
        const viewed = await products(5);
        const goes = await products(3);
        await category([main, ...similar]);
        await storeList(main, "similar", similar, "content");
        await storeList(main, "also_viewed", viewed, "co_view");
        await storeList(main, "goes_with", goes, "co_buy");

        const response = await client.get("/api/v1/products/recs-anchor-a");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const recs = response.body().data.recs;
        assert.deepEqual(recs.similar.kind, "similar");
        assert.equal(recs.similar.source, "list");
        assert.sameMembers(recs.similar.ids, similar);
        assert.isTrue(recs.similar.sources.every((source: string) => source === "content"));
        assert.equal(recs.also_viewed.kind, "also_viewed");
        assert.sameMembers(recs.also_viewed.ids, viewed);
        assert.deepEqual(recs.goes_with.ids, goes, "complements keep their order (no diversity re-rank)");
        assert.deepEqual(recs.goes_with.sources, ["co_buy", "co_buy", "co_buy"]);
    });

    test("fallbacks: same category by popularity for W1, W2 hands over to W1, W3 hides", async ({ client, assert }) => {
        const main = await anchor("recs-anchor-b");
        const siblings = await products(5);
        await category([main, ...siblings]);
        await storeList(main, "also_viewed", siblings.slice(0, 2), "co_view");
        await storeList(main, "goes_with", siblings.slice(0, 1), "co_cart");

        const response = await client.get("/api/v1/products/recs-anchor-b");
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const recs = response.body().data.recs;
        assert.equal(recs.similar.source, "fallback");
        assert.sameMembers(recs.similar.ids, siblings);
        assert.isTrue(recs.similar.sources.every((source: string) => source === "fallback"));
        assert.equal(recs.also_viewed.kind, "similar", "fewer than 4 gated co-views hand over to W1's list");
        assert.isNull(recs.goes_with, "one complement is never padded: the widget hides");
    });

    test("an item that can no longer be sold, and the anchor itself, never show", async ({ client, assert }) => {
        const main = await anchor("recs-anchor-c");
        const similar = await products(6);
        await category([main, ...similar]);
        await storeList(main, "similar", [main, ...similar], "content");
        await admin().from("products").where("id", similar[0]!).update({ stock_status: "outofstock" });
        await admin().from("products").where("id", similar[1]!).update({ status: "draft" });

        const response = await client.get("/api/v1/products/recs-anchor-c");
        response.assertStatus(200);
        const ids = response.body().data.recs.similar.ids as number[];
        assert.notInclude(ids, main);
        assert.notInclude(ids, similar[0]);
        assert.notInclude(ids, similar[1]);
        assert.lengthOf(ids, 4);
    });

    test("another shop's list is never read (RLS + the tenant predicate)", async ({ client, assert }) => {
        const main = await anchor("recs-anchor-d");
        const foreign = await products(6, OTHER_TENANT_ID);
        await storeList(main, "similar", foreign, "content", OTHER_TENANT_ID).catch(() => undefined);
        const response = await client.get("/api/v1/products/recs-anchor-d");
        response.assertStatus(200);
        assert.isNull(response.body().data.recs.similar);
    });

    test("cached with the detail: a warm hit runs no SQL; the recs tag busts it; the cached body still matches the spec", async ({
        client,
        assert,
    }) => {
        const main = await anchor("recs-anchor-e");
        const first = await products(5);
        const second = await products(5);
        await category([main]);
        await storeList(main, "similar", first, "content");

        const cold = await client.get("/api/v1/products/recs-anchor-e");
        cold.assertStatus(200);
        assert.sameMembers(cold.body().data.recs.similar.ids, first);

        await storeList(main, "similar", second, "content");
        const { result: warm, statements } = await recordStatements(() => client.get("/api/v1/products/recs-anchor-e"));
        warm.assertStatus(200);
        warm.assertAgainstApiSpec();
        assert.sameMembers(warm.body().data.recs.similar.ids, first, "a warm hit serves the cached lists");
        assert.lengthOf(
            statements.filter((sql) => sql.includes("product_neighbors")),
            0,
        );

        await inTenant(TEST_TENANT_ID, () => CacheInvalidation.neighborsChanged(TEST_TENANT_ID, [main]));
        const fresh = await client.get("/api/v1/products/recs-anchor-e");
        fresh.assertStatus(200);
        fresh.assertAgainstApiSpec();
        assert.sameMembers(fresh.body().data.recs.similar.ids, second, "the nightly run's bust shows the new list");
    });

    test("the coarse recs:all bust reaches every product detail", async ({ client, assert }) => {
        const main = await anchor("recs-anchor-f");
        const first = await products(4);
        const second = await products(4);
        await category([main]);
        await storeList(main, "similar", first, "content");
        (await client.get("/api/v1/products/recs-anchor-f")).assertStatus(200);
        await storeList(main, "similar", second, "content");
        await inTenant(TEST_TENANT_ID, () =>
            CacheInvalidation.neighborsChanged(TEST_TENANT_ID, [main, ...first, ...second], null, 2),
        );
        const fresh = await client.get("/api/v1/products/recs-anchor-f");
        assert.sameMembers(fresh.body().data.recs.similar.ids, second);
    });
});
