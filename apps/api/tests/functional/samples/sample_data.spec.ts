import drive from "@adonisjs/drive/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { CouponFactory } from "#factories/coupon_factory";
import { UserFactory } from "#factories/user_factory";
import type User from "#models/user";
import { SampleDataService } from "#services/samples/sample_data_service";
import { SHOP_KINDS } from "#services/samples/sample_kinds";
import { nextNumber } from "#services/tenant_numbering_service";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeDraftOrder } from "#tests/helpers/orders";
import {
    markedIds,
    resetSamples,
    sampleStatus,
    sampleTableCounts,
    seedSamples,
    sharedPhotoFiles,
    shopMediaFiles,
    stampSamples,
} from "#tests/helpers/samples";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

const ENDPOINT = "/api/v1/admin/samples";

const owner = (): Promise<User> => UserFactory.apply("owner").create();
/** The seeding a request starts goes on after its answer. */
async function settled(): Promise<void> {
    for (let n = 0; n < 100 && (await sampleStatus()).state === "pending"; n += 1) await new Promise((r) => setTimeout(r, 100));
}
const remove = () => runInTestTenant(() => SampleDataService.remove());

test.group("Samples / seeding and removing", (group) => {
    group.each.setup(() => resetSamples());
    group.teardown(() => resetSamples());

    test("fills a shop once, and removing leaves no row behind and the shared photos in place", async ({ client, assert }) => {
        const before = await sampleTableCounts();
        assert.equal(await seedSamples("fashion"), "ready");
        const status = await sampleStatus();
        assert.deepInclude(status, {
            state: "ready",
            kind: "fashion",
            products: 8,
            orders: 7,
            customers: 4,
            categories: 2,
            edited: 0,
        });
        const photos = await sharedPhotoFiles();
        assert.lengthOf(
            photos.filter((key) => key.endsWith(".webp") && !key.includes("/banners-")),
            4 *
                new Set(
                    photos
                        .map((key) => key.replace(/(-(large|medium|thumbnail))?\.\w+$/, ""))
                        .filter((key) => key.includes("/fashion/") && !key.includes("/banners-")),
                ).size,
        );
        assert.deepEqual(await shopMediaFiles(), [], "nothing is copied into the shop");

        const res = await client.delete(ENDPOINT).loginAs(await owner());
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepInclude(res.body().data, {
            state: "removed",
            removed: { products: 8, categories: 2, orders: 7, customers: 4 },
            kept: { products: 0, categories: 0 },
        });
        assert.deepEqual(await sampleTableCounts(), before);
        assert.deepEqual(await sharedPhotoFiles(), photos);

        const again = await client.delete(ENDPOINT).loginAs(await owner());
        again.assertStatus(200);
        assert.deepEqual(again.body().data.removed, { products: 0, categories: 0, orders: 0, customers: 0 });
        assert.equal(await SampleDataService.ensure(TEST_TENANT_ID), "none", "removed samples never come back");
    });

    test("every kind of shop has a pack that seeds: {$self}")
        .with([...SHOP_KINDS])
        .run(async ({ assert }, kind) => {
            assert.equal(await seedSamples(kind), "ready");
            assert.deepInclude(await sampleStatus(), { kind, products: 8, orders: 7 });
            const featured = await db
                .from("products")
                .where({ tenant_id: TEST_TENANT_ID, featured: true })
                .count("* as n")
                .first();
            assert.equal(Number(featured.n), 4);
        });

    test("a shop that skipped the kind question gets the general pack", async ({ assert }) => {
        assert.equal(await seedSamples(null), "ready");
        assert.equal((await sampleStatus()).kind, "other");
    });

    test("two calls at once seed once", async ({ assert }) => {
        await stampSamples();
        const outcomes = await Promise.all([SampleDataService.ensure(TEST_TENANT_ID), SampleDataService.ensure(TEST_TENANT_ID)]);
        assert.include(outcomes, "ready");
        assert.lengthOf(await markedIds("product"), 8);
        assert.lengthOf(await markedIds("order"), 7);
        assert.equal((await sampleTableCounts()).products, 8);
    });

    test("a broken photo store never throws, leaves nothing behind, and a later try succeeds", async ({ assert, cleanup }) => {
        await stampSamples();
        const disk = drive.use("media") as unknown as { put: (...args: unknown[]) => Promise<void> };
        const put = disk.put;
        disk.put = async () => {
            throw new Error("bucket down");
        };
        cleanup(() => {
            disk.put = put;
        });
        assert.equal(await SampleDataService.ensure(TEST_TENANT_ID), "pending");
        assert.equal((await sampleTableCounts()).products, 0);
        disk.put = put;
        await db
            .from("tenants")
            .where("id", TEST_TENANT_ID)
            .update({ attributes: db.raw(`jsonb_set(attributes, '{samples,state}', '"pending"')`) });
        assert.equal(await SampleDataService.seed(BigInt(TEST_TENANT_ID)), "ready");
    });

    test("sample orders take numbers 1 to 7 and the first real one is still 1000", async ({ assert }) => {
        await seedSamples();
        const rows = await db.from("orders").where("tenant_id", TEST_TENANT_ID).orderBy("order_number").select("order_number");
        assert.deepEqual(
            rows.map((row) => Number(row.order_number)),
            [1, 2, 3, 4, 5, 6, 7],
        );
        assert.equal(await nextNumber("order", { client: db.connection(), tenantId: TEST_TENANT_ID }), 1000);
    });

    test("sample people have no way to be contacted", async ({ assert }) => {
        await seedSamples();
        const people = await db.from("customers").where("tenant_id", TEST_TENANT_ID).select("phone", "user_id");
        for (const person of people) assert.deepEqual(person, { phone: null, user_id: null });
        const contacts = await db.from("order_addresses").where("tenant_id", TEST_TENANT_ID).select("phone", "email");
        for (const contact of contacts) assert.deepEqual(contact, { phone: null, email: null });
    });

    test("removal takes cart lines and stock movements with the products", async ({ client, assert }) => {
        await seedSamples();
        const [productId] = await markedIds("product");
        (await client.post("/api/v1/cart/items").json({ product_id: productId, quantity: 1 })).assertStatus(200);
        const item = await db.from("inventory_items").where("product_id", productId).firstOrFail();
        await db.table("inventory_movements").insert({
            tenant_id: TEST_TENANT_ID,
            inventory_item_id: item.id,
            kind: "sale",
            quantity_delta: -1,
            occurred_at: new Date(),
            created_at: new Date(),
            updated_at: new Date(),
        });
        const result = await remove();
        assert.equal(result.removed.products, 8);
        assert.isNull(await db.from("cart_items").where("product_id", productId).first());
    });

    test("samples that gave up are tried again later, but only in a shop without a product", async ({ assert }) => {
        const giveUp = async (minutesAgo: number) => {
            await stampSamples("fashion");
            await SampleDataService.markFailed(BigInt(TEST_TENANT_ID));
            const at = JSON.stringify(new Date(Date.now() - minutesAgo * 60_000).toISOString());
            await db
                .from("tenants")
                .where("id", TEST_TENANT_ID)
                .update({ attributes: db.raw("jsonb_set(attributes, '{samples,at}', ?::jsonb)", [at]) });
        };
        await giveUp(2);
        assert.equal((await sampleStatus()).state, "failed", "too early");

        await giveUp(6);
        assert.equal((await sampleStatus()).state, "pending");

        await resetSamples();
        await giveUp(6);
        await createTaxableProduct({ regularPrice: 100_000 });
        assert.equal((await sampleStatus()).state, "failed", "the merchant went on without them");
    });

    test("an edited product, its category and its photo stay", async ({ client, assert }) => {
        await seedSamples();
        const [productId] = await markedIds("product");
        const admin = await owner();
        (
            await client.patch(`/api/v1/admin/products/${productId}`).loginAs(admin).json({ regular_price: 12_340_000 })
        ).assertStatus(200);
        assert.equal((await sampleStatus()).products, 7, "the edit made it the shop's own");

        const result = await remove();
        assert.deepEqual(result.removed, { products: 7, categories: 1, orders: 7, customers: 4 });
        assert.deepEqual(result.kept, { products: 0, categories: 1 });
        const left = await db.from("products").where("tenant_id", TEST_TENANT_ID).select("id", "regular_price");
        assert.deepEqual(
            left.map((row) => [Number(row.id), Number(row.regular_price)]),
            [[productId, 12_340_000]],
        );
        assert.equal((await sampleTableCounts()).product_images, 1);
        const photo = await db.from("media").where("tenant_id", TEST_TENANT_ID).firstOrFail();
        (await client.delete(`/api/v1/admin/media/${photo.id}?force=1`).loginAs(admin)).assertStatus(204);
        assert.include(await sharedPhotoFiles(), String(photo.url).split("/").slice(-4).join("/"), "other shops still show it");
    });

    test("a save that changes nothing keeps the marker", async ({ client, assert }) => {
        await seedSamples();
        const [productId] = await markedIds("product");
        const row = await db.from("products").where("id", productId).firstOrFail();
        const res = await client
            .patch(`/api/v1/admin/products/${productId}`)
            .loginAs(await owner())
            .json({ regular_price: Number(row.regular_price) });
        res.assertStatus(200);
        assert.isTrue(res.body().data.is_sample);
        assert.include(await markedIds("product"), productId);
    });

    test("deleting a sample category does not turn its products into the merchant's", async ({ client, assert }) => {
        await seedSamples();
        const [categoryId] = await markedIds("category");
        (await client.delete(`/api/v1/admin/categories/${categoryId}`).loginAs(await owner())).assertStatus(204);
        assert.lengthOf(await markedIds("product"), 8);
        assert.equal((await remove()).removed.products, 8);
    });

    test("a product a real order names stays; one an unsent checkout names goes", async ({ assert }) => {
        await seedSamples();
        const [sold, browsed] = await markedIds("product");
        const real = await makeDraftOrder({ productId: sold, quantity: 1, price: 1000 });
        await db.from("orders").where("id", String(real.id)).update({ status: "processing" });
        await makeDraftOrder({ productId: browsed, quantity: 1, price: 1000 });
        const result = await remove();
        assert.equal(result.removed.products, 7);
        assert.equal(result.kept.products, 1);
        assert.isNotNull(await db.from("products").where("id", sold).first());
        assert.lengthOf(await db.from("orders").where("tenant_id", TEST_TENANT_ID), 2);
    });

    test("a product or category a coupon is limited to stays, so the coupon never widens to the whole shop", async ({
        assert,
    }) => {
        await seedSamples();
        const [productId] = await markedIds("product");
        const [categoryId] = await markedIds("category");
        const coupon = await CouponFactory.create();
        const scope = { tenant_id: TEST_TENANT_ID, coupon_id: String(coupon.id), mode: "include" };
        await db.table("coupon_product_constraints").insert({ ...scope, product_id: productId });
        await db.table("coupon_category_constraints").insert({ ...scope, category_id: categoryId });
        const result = await remove();
        assert.equal(result.kept.products, 1);
        assert.lengthOf(await db.from("coupon_product_constraints").where("coupon_id", String(coupon.id)), 1);
        assert.lengthOf(await db.from("coupon_category_constraints").where("coupon_id", String(coupon.id)), 1);
        await db.from("coupons").where("id", String(coupon.id)).delete();
    });

    test("a sample product that only sample orders name can be deleted for good", async ({ client, assert }) => {
        await seedSamples();
        const line = await db
            .from("order_line_items as li")
            .join("orders as o", "o.id", "li.order_id")
            .where("o.tenant_id", TEST_TENANT_ID)
            .where("o.created_via", "sample")
            .select("li.product_id")
            .firstOrFail();
        const res = await client.delete(`/api/v1/admin/products/${line.product_id}?force=1`).loginAs(await owner());
        res.assertStatus(204);
        assert.isNull(await db.from("products").where("id", String(line.product_id)).first());
    });

    test("removal leaves the merchant's own product alone, even in a sample category", async ({ assert }) => {
        await seedSamples();
        const [categoryId] = await markedIds("category");
        const own = await createTaxableProduct({ regularPrice: 1_000_000 });
        await db
            .table("product_category_links")
            .insert({ tenant_id: TEST_TENANT_ID, product_id: String(own.id), category_id: categoryId });
        const result = await remove();
        assert.deepEqual(result.kept, { products: 0, categories: 1 });
        assert.isNotNull(await db.from("products").where("id", String(own.id)).first());
    });

    test("a shop without samples adds a pack, removes it and adds another", async ({ client, assert }) => {
        const user = await owner();
        assert.isTrue((await sampleStatus()).can_add);
        for (const kind of ["food", "fashion"]) {
            const res = await client.post(ENDPOINT).json({ kind }).loginAs(user);
            res.assertStatus(202);
            res.assertAgainstApiSpec();
            assert.deepInclude(res.body().data, { state: "pending", kind, can_add: false });
            await settled();
            assert.deepInclude(await sampleStatus(), { state: "ready", products: 8, orders: 7, can_add: false });
            const twice = await client.post(ENDPOINT).json({ kind }).loginAs(user);
            twice.assertStatus(409);
            assert.equal(twice.body().errors[0].code, "E_SAMPLES_PRESENT");
            await remove();
        }
        (await client.post(ENDPOINT).json({ kind: "cars" }).loginAs(user)).assertStatus(422);
        const staff = await UserFactory.apply("staff").create();
        (await client.post(ENDPOINT).json({ kind: "food" }).loginAs(staff)).assertStatus(403);
    });

    test("samples cannot be added over an order of the shop's own", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1000 });
        const order = await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 1000 });
        assert.isTrue((await sampleStatus()).can_add, "a draft is no order yet");
        await db.from("orders").where("id", String(order.id)).update({ status: "processing", created_via: "checkout" });
        assert.isFalse((await sampleStatus()).can_add);
        const res = await client
            .post(ENDPOINT)
            .json({ kind: "food" })
            .loginAs(await owner());
        res.assertStatus(409);
        assert.equal(res.body().errors[0].code, "E_SAMPLES_ORDERS");
    });

    test("GET answers the state, and staff without the setting are refused", async ({ client, assert }) => {
        const admin = await owner();
        const empty = await client.get(ENDPOINT).loginAs(admin);
        empty.assertStatus(200);
        empty.assertAgainstApiSpec();
        assert.equal(empty.body().data.state, "none");
        await seedSamples("digital");
        const ready = await client.get(ENDPOINT).loginAs(admin);
        ready.assertAgainstApiSpec();
        assert.deepInclude(ready.body().data, { state: "ready", kind: "digital", products: 8 });
        const staff = await UserFactory.apply("staff").create();
        (await client.get(ENDPOINT).loginAs(staff)).assertStatus(403);
        (await client.delete(ENDPOINT).loginAs(staff)).assertStatus(403);
        assert.lengthOf(await markedIds("product"), 8);
    });

    test("the short starter home shows only while sample products are in, and is nobody's design", async ({ client, assert }) => {
        await db.from("tenants").where("id", TEST_TENANT_ID).update({ template_key: "bazaar" });
        const design = () => client.get("/api/v1/storefront/design").qs({ template: "bazaar" });
        assert.isNull((await design()).body().data);
        await seedSamples();
        const starter = await design();
        starter.assertStatus(200);
        starter.assertAgainstApiSpec();
        assert.isNull(starter.body().data.version);
        assert.deepEqual(
            starter.body().data.document.pages.home.zones.main.map((section: { type: string }) => section.type),
            [
                "bazaar.hero",
                "bazaar.promo_strip",
                "bazaar.shortcuts",
                "bazaar.promo_tiles",
                "bazaar.newest_rail",
                "bazaar.banner_pair",
                "bazaar.recently_viewed",
            ],
        );
        const { document, refs } = starter.body().data;
        const [hero, , , tiles, , pair] = document.pages.home.zones.main;
        assert.deepEqual(
            [hero, tiles, pair].map((section) => section.settings.slides.length),
            [3, 4, 2],
        );
        for (const slide of [hero, tiles, pair].flatMap((section) => section.settings.slides)) {
            assert.isString(refs.media[slide.image.media_id].url);
            if (slide.link.kind === "category") assert.exists(refs.links[`category:${slide.link.id}`]);
        }
        for (const slide of hero.settings.slides) assert.exists(refs.media[slide.mobile_image.media_id]);
        assert.isNull(await db.from("storefront_designs").where("tenant_id", TEST_TENANT_ID).first());
        await client.delete(ENDPOINT).loginAs(await owner());
        assert.isNull((await design()).body().data);
        assert.isNull(await db.from("media").where("tenant_id", TEST_TENANT_ID).first(), "the banners go with the samples");
        await db.from("tenants").where("id", TEST_TENANT_ID).update({ template_key: "default" });
    });

    test("nothing is sent or announced when the samples arrive", async ({ assert }) => {
        await db.from("admin_notifications").delete();
        await db.from("message_deliveries").delete();
        await seedSamples();
        for (const table of ["admin_notifications", "message_deliveries", "admin_audit_log"]) {
            assert.lengthOf(await db.from(table).where("tenant_id", TEST_TENANT_ID), 0, table);
        }
    });
});
