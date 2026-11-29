import { test } from "@japa/runner";

import Product from "#models/product";
import WishlistItem from "#models/wishlist_item";
import { createTaxableProduct, resetWithFoundation } from "#tests/helpers/cart";
import { createShopper } from "#tests/helpers/shopper";

async function count(productId: number): Promise<number> {
    const row = await WishlistItem.query().where("product_id", productId).count("* as c").first();
    return Number(row?.$extras.c ?? 0);
}

test.group("Account / wishlists + favorites", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
    });

    test("every list endpoint requires a signed-in shopper", async ({ client }) => {
        for (const response of [
            await client.get("/api/v1/account/wishlists"),
            await client.get("/api/v1/account/favorites"),
            await client.put("/api/v1/account/favorites/1"),
            await client.post("/api/v1/account/wishlists").json({ name: "x" }),
        ]) {
            response.assertStatus(401);
        }
    });

    test("the heart is idempotent both ways and lands on the default list", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const { user } = await createShopper();
        const id = Number(product.id);

        const first = await client.put(`/api/v1/account/favorites/${id}`).loginAs(user);
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        const second = await client.put(`/api/v1/account/favorites/${id}`).loginAs(user);
        second.assertStatus(200);
        assert.equal(second.body().data.id, first.body().data.id);
        assert.equal(await count(id), 1);

        const favorites = await client.get("/api/v1/account/favorites").loginAs(user);
        favorites.assertStatus(200);
        favorites.assertAgainstApiSpec();
        assert.deepEqual(favorites.body().data.product_ids, [id]);

        (await client.delete(`/api/v1/account/favorites/${id}`).loginAs(user)).assertStatus(204);
        (await client.delete(`/api/v1/account/favorites/${id}`).loginAs(user)).assertStatus(204);
        assert.equal(await count(id), 0);
    });

    test("an unpublished product cannot be hearted", async ({ client }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await Product.query().where("id", Number(product.id)).update({ status: "draft" });
        const { user } = await createShopper();
        (await client.put(`/api/v1/account/favorites/${product.id}`).loginAs(user)).assertStatus(404);
    });

    test("named lists: create, duplicate name, rename, default protected, delete", async ({ client, assert }) => {
        const { user } = await createShopper();
        const index = await client.get("/api/v1/account/wishlists").loginAs(user).header("Accept-Language", "fa");
        index.assertStatus(200);
        index.assertAgainstApiSpec();
        const defaultList = index.body().data[0];
        assert.isTrue(defaultList.is_default);
        assert.equal(defaultList.name, "علاقه‌مندی‌ها");

        const created = await client.post("/api/v1/account/wishlists").loginAs(user).json({ name: "هدیه تولد" });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        const listId = created.body().data.id;

        const duplicate = await client.post("/api/v1/account/wishlists").loginAs(user).json({ name: "هدیه تولد" });
        duplicate.assertStatus(422);
        assert.equal(duplicate.body().errors[0].code, "E_WISHLIST_NAME_TAKEN");

        const renamed = await client.patch(`/api/v1/account/wishlists/${listId}`).loginAs(user).json({ name: "Birthday" });
        renamed.assertStatus(200);
        renamed.assertAgainstApiSpec();
        assert.equal(renamed.body().data.name, "Birthday");

        const protectedRename = await client
            .patch(`/api/v1/account/wishlists/${defaultList.id}`)
            .loginAs(user)
            .json({ name: "x" });
        protectedRename.assertStatus(422);
        assert.equal(protectedRename.body().errors[0].code, "E_WISHLIST_DEFAULT");
        (await client.delete(`/api/v1/account/wishlists/${defaultList.id}`).loginAs(user)).assertStatus(422);

        (await client.delete(`/api/v1/account/wishlists/${listId}`).loginAs(user)).assertStatus(204);
        const after = await client.get("/api/v1/account/wishlists").loginAs(user);
        assert.lengthOf(after.body().data, 1);
    });

    test("list items carry live product cards and can move between lists", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000, salePrice: 900_000 });
        const { user } = await createShopper();
        const favorites = await client.get("/api/v1/account/favorites").loginAs(user);
        const defaultId = favorites.body().data.wishlist_id;
        await client.put(`/api/v1/account/favorites/${product.id}`).loginAs(user);
        const gift = await client.post("/api/v1/account/wishlists").loginAs(user).json({ name: "Gift" });
        const giftId = gift.body().data.id;

        const items = await client.get(`/api/v1/account/wishlists/${defaultId}/items`).loginAs(user);
        items.assertStatus(200);
        items.assertAgainstApiSpec();
        assert.equal(items.body().data[0].product.effective_price, 900_000);
        assert.equal(items.body().data[0].product.stock_status, "in_stock");

        const moved = await client
            .post(`/api/v1/account/wishlists/${defaultId}/items/${product.id}/move`)
            .loginAs(user)
            .json({ to_wishlist_id: giftId });
        moved.assertStatus(200);
        moved.assertAgainstApiSpec();
        assert.equal(moved.body().data.wishlist_id, giftId);
        const lists = await client.get("/api/v1/account/wishlists").loginAs(user);
        const byId = new Map(lists.body().data.map((row: { id: number; item_count: number }) => [row.id, row.item_count]));
        assert.equal(byId.get(defaultId), 0);
        assert.equal(byId.get(giftId), 1);

        const added = await client.put(`/api/v1/account/wishlists/${defaultId}/items/${product.id}`).loginAs(user);
        added.assertStatus(200);
        added.assertAgainstApiSpec();
        (await client.delete(`/api/v1/account/wishlists/${giftId}/items/${product.id}`).loginAs(user)).assertStatus(204);
    });

    test("another shopper's list is 404 for every operation", async ({ client }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const owner = await createShopper();
        const intruder = await createShopper();
        const created = await client.post("/api/v1/account/wishlists").loginAs(owner.user).json({ name: "Mine" });
        const listId = created.body().data.id;

        (await client.get(`/api/v1/account/wishlists/${listId}/items`).loginAs(intruder.user)).assertStatus(404);
        (await client.patch(`/api/v1/account/wishlists/${listId}`).loginAs(intruder.user).json({ name: "x" })).assertStatus(404);
        (await client.delete(`/api/v1/account/wishlists/${listId}`).loginAs(intruder.user)).assertStatus(404);
        (await client.put(`/api/v1/account/wishlists/${listId}/items/${product.id}`).loginAs(intruder.user)).assertStatus(404);
    });
});
