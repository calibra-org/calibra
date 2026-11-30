import cache from "@adonisjs/cache/services/main";
import { test } from "@japa/runner";

import AdminAuditLog from "#models/admin_audit_log";
import User from "#models/user";
import { createTaxableProduct } from "#tests/helpers/cart";
import { createDeal } from "#tests/helpers/deals";
import { truncateAndCleanup } from "#tests/helpers/truncate";

import { createAdmin } from "../catalog/helpers.js";

async function auditCount(action: string): Promise<number> {
    return (await AdminAuditLog.query().where("action", action)).length;
}

const translations = [
    { locale: "fa", title: "منتخب یلدا", description: "کالاهای منتخب" },
    { locale: "en", title: "Yalda picks" },
];

test.group("Admin + storefront collections", (group) => {
    let admin: User;
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await cache.clear();
        admin = await createAdmin();
        return cleanup;
    });

    test("requires an authenticated admin", async ({ client }) => {
        (await client.get("/api/v1/admin/collections")).assertStatus(401);
        const shopper = await User.create({
            email: "shopper@collections.test",
            passwordHash: "Passw0rd1!",
            role: "customer",
            locale: "fa",
        });
        (await client.get("/api/v1/admin/collections").loginAs(shopper)).assertStatus(403);
    });

    test("manual collection: create with ordered items, reorder them, and read it on the storefront", async ({
        client,
        assert,
    }) => {
        const a = await createTaxableProduct({ regularPrice: 1_000_000 });
        const b = await createTaxableProduct({ regularPrice: 2_000_000 });
        const created = await client
            .post("/api/v1/admin/collections")
            .loginAs(admin)
            .json({ slug: "yalda-picks", type: "manual", translations, product_ids: [Number(b.id), Number(a.id)] });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        const id = created.body().data.id;
        assert.equal(created.body().data.product_count, 2);
        assert.equal(await auditCount("collections.create"), 1);

        const header = await client.get("/api/v1/collections/yalda-picks");
        header.assertStatus(200);
        header.assertAgainstApiSpec();
        assert.equal(header.body().data.title, "منتخب یلدا");

        const products = await client.get("/api/v1/products").qs({ collection: "yalda-picks" });
        products.assertAgainstApiSpec();
        assert.deepEqual(
            products.body().data.map((p: { id: number }) => p.id),
            [Number(b.id), Number(a.id)],
        );

        const same = await client
            .patch(`/api/v1/admin/collections/${id}`)
            .loginAs(admin)
            .json({ product_ids: [Number(b.id), Number(a.id)] });
        same.assertStatus(200);
        assert.equal(await auditCount("collections.update"), 0);

        const swapped = await client
            .patch(`/api/v1/admin/collections/${id}`)
            .loginAs(admin)
            .json({ product_ids: [Number(a.id), Number(b.id)] });
        swapped.assertAgainstApiSpec();
        assert.deepEqual(swapped.body().data.product_ids, [Number(a.id), Number(b.id)]);
        const reordered = await client.get("/api/v1/products").qs({ collection: "yalda-picks" });
        assert.deepEqual(
            reordered.body().data.map((p: { id: number }) => p.id),
            [Number(a.id), Number(b.id)],
        );
    });

    test("rule collection: live preview, then the listing evaluates the same rule", async ({ client, assert }) => {
        const cheap = await createTaxableProduct({ regularPrice: 1_000_000 });
        const dealt = await createTaxableProduct({ regularPrice: 2_000_000 });
        await createTaxableProduct({ regularPrice: 9_000_000 });
        await createDeal(dealt, { dealPrice: 1_000_000 });

        const rules = { max_price: 1_500_000, sort: "price_asc" };
        const preview = await client.post("/api/v1/admin/collections/preview").loginAs(admin).json({ rules });
        preview.assertStatus(200);
        preview.assertAgainstApiSpec();
        assert.equal(preview.body().data.matched, 2);

        const onDeal = await client
            .post("/api/v1/admin/collections/preview")
            .loginAs(admin)
            .json({ rules: { on_deal: true, min_discount: 40 } });
        assert.deepEqual(
            onDeal.body().data.products.map((p: { id: number }) => p.id),
            [Number(dealt.id)],
        );

        await client
            .post("/api/v1/admin/collections")
            .loginAs(admin)
            .json({ slug: "under-150", type: "rule", rules, translations });
        const listing = await client.get("/api/v1/products").qs({ collection: "under-150" });
        assert.sameMembers(
            listing.body().data.map((p: { id: number }) => p.id),
            [Number(cheap.id), Number(dealt.id)],
        );
    });

    test("refuses a bad or taken slug and a missing Persian title; private collections are 404 publicly", async ({
        client,
        assert,
    }) => {
        const bad = await client
            .post("/api/v1/admin/collections")
            .loginAs(admin)
            .json({ slug: "Bad Slug", type: "manual", translations });
        bad.assertStatus(422);
        assert.equal(bad.body().errors[0].rule, "collection.invalid_slug");

        await client
            .post("/api/v1/admin/collections")
            .loginAs(admin)
            .json({ slug: "taken", type: "manual", translations, is_public: false });
        const taken = await client
            .post("/api/v1/admin/collections")
            .loginAs(admin)
            .json({ slug: "taken", type: "manual", translations });
        assert.equal(taken.body().errors[0].rule, "collection.slug_taken");

        const untitled = await client
            .post("/api/v1/admin/collections")
            .loginAs(admin)
            .json({ slug: "untitled", type: "manual", translations: [{ locale: "en", title: "Only English" }] });
        assert.equal(untitled.body().errors[0].rule, "collection.title_required");

        (await client.get("/api/v1/collections/taken")).assertStatus(404);
        const empty = await client.get("/api/v1/products").qs({ collection: "taken" });
        assert.lengthOf(empty.body().data, 0);
    });

    test("home collections: public + show on home + non-empty, in collection order; reorder and delete", async ({
        client,
        assert,
    }) => {
        const a = await createTaxableProduct({ regularPrice: 1_000_000 });
        const first = await client
            .post("/api/v1/admin/collections")
            .loginAs(admin)
            .json({ slug: "first", type: "manual", translations, show_on_home: true, product_ids: [Number(a.id)] });
        const second = await client
            .post("/api/v1/admin/collections")
            .loginAs(admin)
            .json({ slug: "second", type: "manual", translations, show_on_home: true, product_ids: [Number(a.id)] });
        await client
            .post("/api/v1/admin/collections")
            .loginAs(admin)
            .json({ slug: "empty", type: "manual", translations, show_on_home: true });

        const home = await client.get("/api/v1/storefront/home-collections");
        home.assertStatus(200);
        home.assertAgainstApiSpec();
        assert.deepEqual(
            home.body().data.rails.map((r: { collection: { slug: string } }) => r.collection.slug),
            ["first", "second"],
        );
        assert.isTrue(home.body().data.fallback_enabled);

        const list = await client.get("/api/v1/admin/collections").loginAs(admin);
        list.assertAgainstApiSpec();
        const ids = list.body().data.map((c: { id: number }) => c.id);
        const reordered = await client
            .post("/api/v1/admin/collections/reorder")
            .loginAs(admin)
            .json({ ids: [...ids].reverse() });
        reordered.assertStatus(200);
        reordered.assertAgainstApiSpec();
        const after = await client.get("/api/v1/storefront/home-collections");
        assert.deepEqual(
            after.body().data.rails.map((r: { collection: { slug: string } }) => r.collection.slug),
            ["second", "first"],
        );

        (await client.delete(`/api/v1/admin/collections/${first.body().data.id}`).loginAs(admin)).assertStatus(204);
        const shown = await client.get(`/api/v1/admin/collections/${second.body().data.id}`).loginAs(admin);
        shown.assertStatus(200);
        shown.assertAgainstApiSpec();
        (await client.get(`/api/v1/admin/collections/${first.body().data.id}`).loginAs(admin)).assertStatus(404);
    });
});
