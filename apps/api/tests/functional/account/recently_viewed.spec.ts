import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { RECENTLY_VIEWED_LIMIT } from "#controllers/account/recently_viewed_controller";
import RecentlyViewedProduct from "#models/recently_viewed_product";
import { createTaxableProduct, resetWithFoundation } from "#tests/helpers/cart";
import { createShopper } from "#tests/helpers/shopper";

test.group("Account / recently viewed", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
    });

    test("requires a signed-in shopper", async ({ client }) => {
        (await client.get("/api/v1/account/recently-viewed")).assertStatus(401);
        (await client.post("/api/v1/account/recently-viewed").json({ items: [{ product_id: 1 }] })).assertStatus(401);
    });

    test("records views newest first and bumps a re-viewed product", async ({ client, assert }) => {
        const [a, b] = [await createTaxableProduct({ regularPrice: 1_000 }), await createTaxableProduct({ regularPrice: 2_000 })];
        const { user } = await createShopper();
        const base = DateTime.utc().minus({ hours: 1 });
        const record = await client
            .post("/api/v1/account/recently-viewed")
            .loginAs(user)
            .json({
                items: [
                    { product_id: Number(a.id), viewed_at: base.toISO() },
                    { product_id: Number(b.id), viewed_at: base.plus({ minutes: 5 }).toISO() },
                ],
            });
        record.assertStatus(204);

        const listed = await client.get("/api/v1/account/recently-viewed").loginAs(user);
        listed.assertStatus(200);
        listed.assertAgainstApiSpec();
        assert.deepEqual(
            listed.body().data.map((row: { product_id: number }) => row.product_id),
            [Number(b.id), Number(a.id)],
        );

        await client
            .post("/api/v1/account/recently-viewed")
            .loginAs(user)
            .json({ items: [{ product_id: Number(a.id) }] });
        const bumped = await client.get("/api/v1/account/recently-viewed").loginAs(user);
        assert.equal(bumped.body().data[0].product_id, Number(a.id));
        assert.lengthOf(bumped.body().data, 2);
    });

    test("a guest batch merges without moving newer server views back in time", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000 });
        const { user } = await createShopper();
        await client
            .post("/api/v1/account/recently-viewed")
            .loginAs(user)
            .json({ items: [{ product_id: Number(product.id) }] });
        const before = await RecentlyViewedProduct.query().where("product_id", Number(product.id)).firstOrFail();

        await client
            .post("/api/v1/account/recently-viewed")
            .loginAs(user)
            .json({
                items: [
                    { product_id: Number(product.id), viewed_at: DateTime.utc().minus({ days: 3 }).toISO() },
                    { product_id: 999999 },
                ],
            });
        const after = await RecentlyViewedProduct.query().where("product_id", Number(product.id)).firstOrFail();
        assert.equal(after.viewedAt.toMillis(), before.viewedAt.toMillis());
        assert.equal(
            await RecentlyViewedProduct.query()
                .count("* as c")
                .first()
                .then((r) => Number(r?.$extras.c)),
            1,
        );
    });

    test(`keeps only the newest ${RECENTLY_VIEWED_LIMIT} views per shopper`, async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const products = [];
        for (let i = 0; i < RECENTLY_VIEWED_LIMIT + 5; i++)
            products.push(await createTaxableProduct({ regularPrice: 1_000 + i }));
        const base = DateTime.utc().minus({ days: 1 });
        const items = products.map((p, i) => ({ product_id: Number(p.id), viewed_at: base.plus({ minutes: i }).toISO() }));
        await client
            .post("/api/v1/account/recently-viewed")
            .loginAs(user)
            .json({ items: items.slice(0, 40) });
        await client
            .post("/api/v1/account/recently-viewed")
            .loginAs(user)
            .json({ items: items.slice(40) });

        const rows = await RecentlyViewedProduct.query().where("customer_id", Number(customer.id));
        assert.lengthOf(rows, RECENTLY_VIEWED_LIMIT);
        const kept = new Set(rows.map((r) => Number(r.productId)));
        for (const dropped of products.slice(0, 5)) assert.isFalse(kept.has(Number(dropped.id)));
    });

    test("clear-all and forget-one", async ({ client, assert }) => {
        const [a, b] = [await createTaxableProduct({ regularPrice: 1_000 }), await createTaxableProduct({ regularPrice: 2_000 })];
        const { user } = await createShopper();
        await client
            .post("/api/v1/account/recently-viewed")
            .loginAs(user)
            .json({ items: [{ product_id: Number(a.id) }, { product_id: Number(b.id) }] });
        (await client.delete(`/api/v1/account/recently-viewed/${a.id}`).loginAs(user)).assertStatus(204);
        const one = await client.get("/api/v1/account/recently-viewed").loginAs(user);
        assert.lengthOf(one.body().data, 1);
        (await client.delete("/api/v1/account/recently-viewed").loginAs(user)).assertStatus(204);
        const none = await client.get("/api/v1/account/recently-viewed").loginAs(user);
        assert.lengthOf(none.body().data, 0);
    });
});
