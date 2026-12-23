import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { UserFactory } from "#factories/user_factory";
import { SampleDataService } from "#services/samples/sample_data_service";
import { SAMPLE_REVIEWER_EMAIL } from "#services/samples/shop/snapshot";
import { takeSampleShop } from "#services/samples/shop/take";
import { markedIds, resetSamples, sampleStatus, sampleTableCounts, seedSamples } from "#tests/helpers/samples";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

const tenant = { tenant_id: TEST_TENANT_ID };
const rowsOf = (table: string) => db.from(table).where(tenant);
const remove = () => runInTestTenant(() => SampleDataService.remove());

async function add(table: string, row: Record<string, unknown>): Promise<number> {
    const [inserted] = await db
        .table(table)
        .insert({ ...tenant, ...row })
        .returning("id");
    return Number(inserted.id ?? inserted);
}

/** Builds a small finished shop, takes its snapshot for `fashion` and leaves the test shop empty. */
async function publishShop(): Promise<void> {
    await seedSamples("fashion");
    const [first, second, third] = await markedIds("product");
    const [parent, child] = await markedIds("category");
    await db.from("product_categories").where("id", child).update({ parent_id: parent });
    const brand = await add("product_brands", {});
    await db
        .table("product_brand_translations")
        .insert({ ...tenant, brand_id: brand, locale: "fa", name: "نگار", slug: "negar" });
    await db.table("product_brand_links").insert({ ...tenant, brand_id: brand, product_id: first });
    for (const [from, to] of [
        [first, second],
        [second, first],
    ])
        await db.table("product_cross_sells").insert({ ...tenant, product_id: from, related_product_id: to, position: 0 });
    await db.table("product_reviews").insert(
        [first, second].map((id) => ({
            ...tenant,
            product_id: id,
            reviewer_name: "سارا",
            reviewer_email: "sara@example.test",
            body: "خوب بود",
            rating: 4,
            status: "approved",
            verified: true,
        })),
    );
    const day = 86_400_000;
    await db.table("deals").insert({
        ...tenant,
        product_id: third,
        deal_price: 1_000_000,
        starts_at: new Date(Date.now() - day),
        ends_at: new Date(Date.now() + day),
    });
    const collection = await add("collections", {
        slug: "picks",
        type: "rule",
        rules: JSON.stringify({ category_ids: [child], brand_ids: [brand], sort: "featured" }),
        show_on_home: true,
    });
    await db.table("collection_translations").insert({ ...tenant, collection_id: collection, locale: "fa", title: "منتخب" });
    await db.table("collection_products").insert({ ...tenant, collection_id: collection, product_id: first, position: 0 });
    await takeSampleShop({ tenantId: TEST_TENANT_ID, kind: "fashion" });

    await rowsOf("collections").delete();
    await db.from("sample_records").where(tenant).delete();
    // oxlint-disable-next-line raayti/orders-listed-scope -- empties the test shop
    await rowsOf("orders").delete();
    for (const table of ["customers", "products", "product_brands", "product_categories", "media"]) await rowsOf(table).delete();
    await db.from("tenants").where("id", TEST_TENANT_ID).update({ attributes: "{}" });
}

test.group("Samples / the full sample shop", (group) => {
    group.each.setup(async () => {
        await resetSamples();
        await publishShop();
    });
    group.teardown(() => resetSamples());

    test("a new shop is a copy with ids of its own, and removing leaves no row behind", async ({ assert }) => {
        const before = await sampleTableCounts();
        assert.equal(before.products + before.product_brands + before.collections, 0);
        assert.equal(await seedSamples("fashion"), "ready");
        assert.deepInclude(await sampleStatus(), { state: "ready", products: 8, orders: 7, customers: 4, categories: 2 });

        const [brand] = await markedIds("brand");
        const [parent, child] = await markedIds("category");
        const rule = await rowsOf("collections").firstOrFail();
        assert.deepInclude(rule.rules, { category_ids: [child], brand_ids: [brand] });
        assert.equal(Number((await db.from("product_categories").where("id", child).firstOrFail()).parent_id), parent);
        assert.lengthOf(await rowsOf("product_cross_sells"), 2);
        assert.lengthOf(await rowsOf("deals").where("ends_at", ">", new Date()), 1);
        for (const review of await rowsOf("product_reviews"))
            assert.deepInclude(review, { reviewer_email: SAMPLE_REVIEWER_EMAIL, verified: false });

        const result = await remove();
        assert.deepEqual(result.removed, { products: 8, categories: 2, orders: 7, customers: 4 });
        assert.deepEqual(result.kept, { products: 0, categories: 0 });
        assert.deepEqual(await sampleTableCounts(), before);
    });

    test("a product the merchant edits loses its made-up reviews and keeps its brand", async ({ client, assert }) => {
        await seedSamples("fashion");
        const [productId] = await markedIds("product");
        const res = await client
            .patch(`/api/v1/admin/products/${productId}`)
            .loginAs(await UserFactory.apply("owner").create())
            .json({ regular_price: 12_340_000 });
        res.assertStatus(200);
        const reviews = await rowsOf("product_reviews").select("product_id");
        assert.lengthOf(reviews, 1);
        assert.notEqual(Number(reviews[0].product_id), productId);
        assert.equal(Number((await db.from("products").where("id", productId).firstOrFail()).review_count), 0);

        await remove();
        assert.lengthOf(await rowsOf("products"), 1);
        assert.lengthOf(await rowsOf("product_brands"), 1);
        assert.lengthOf(await rowsOf("product_reviews"), 0);
    });

    test("deleting a sample product or brand does not make its neighbours the merchant's", async ({ client, assert }) => {
        await seedSamples("fashion");
        const owner = await UserFactory.apply("owner").create();
        const [, second] = await markedIds("product");
        const [brand] = await markedIds("brand");
        await rowsOf("orders").delete();
        (await client.delete(`/api/v1/admin/products/${second}?force=1`).loginAs(owner)).assertStatus(204);
        (await client.delete(`/api/v1/admin/brands/${brand}`).loginAs(owner)).assertStatus(204);
        assert.equal((await remove()).removed.products, 7);
        assert.lengthOf(await rowsOf("products"), 0);
    });

    test("it can be added next to things the shop already has under the same names", async ({ assert }) => {
        const brand = await add("product_brands", {});
        await db
            .table("product_brand_translations")
            .insert({ ...tenant, brand_id: brand, locale: "fa", name: "نگار", slug: "negar" });
        await add("collections", { slug: "picks", type: "manual" });
        assert.equal(await seedSamples("fashion"), "ready");
        const slugs = await rowsOf("collections").orderBy("id").select("slug");
        assert.deepEqual(
            slugs.map((row) => row.slug),
            ["picks", "picks-2"],
        );
        await remove();
        assert.lengthOf(await rowsOf("product_brands"), 1);
        assert.lengthOf(await rowsOf("collections"), 1);
        await rowsOf("collections").delete();
        await rowsOf("product_brands").delete();
    });
});
