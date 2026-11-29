import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import CartSavedItem from "#models/cart_saved_item";
import InventoryItem from "#models/inventory_item";
import Product from "#models/product";
import { createTaxableProduct, resetWithFoundation } from "#tests/helpers/cart";
import { cartTokenFrom, createShopper } from "#tests/helpers/shopper";

/** Add a product as a guest and return the cart token + the new line id. */
async function guestLine(client: ApiClient, productId: number, quantity = 2) {
    const response = await client.post("/api/v1/cart/items").json({ product_id: productId, quantity });
    response.assertStatus(200);
    return { token: cartTokenFrom(response), lineId: response.body().data.items[0].id as number };
}

test.group("Cart / save for later (next purchase)", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
    });

    test("saving a line moves it to saved_items with its variant, quantity and price", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const { token, lineId } = await guestLine(client, Number(product.id), 3);

        const response = await client.post(`/api/v1/cart/items/${lineId}/save-for-later`).cookie("cart_token", token);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const cart = response.body().data;
        assert.lengthOf(cart.items, 0);
        assert.lengthOf(cart.saved_items, 1);
        assert.include(cart.saved_items[0], {
            product_id: Number(product.id),
            variation_id: null,
            quantity: 3,
            price: 1_000_000,
            current_price: 1_000_000,
            purchasable: true,
            stock_status: "in_stock",
        });
    });

    test("saving the same variant twice sums the saved quantity", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 500_000 });
        const { token, lineId } = await guestLine(client, Number(product.id), 1);
        await client.post(`/api/v1/cart/items/${lineId}/save-for-later`).cookie("cart_token", token);
        const again = await client
            .post("/api/v1/cart/items")
            .cookie("cart_token", token)
            .json({ product_id: Number(product.id), quantity: 2 });
        const secondLine = again.body().data.items[0].id as number;
        const response = await client.post(`/api/v1/cart/items/${secondLine}/save-for-later`).cookie("cart_token", token);
        response.assertStatus(200);
        assert.equal(response.body().data.saved_items[0].quantity, 3);
        assert.equal(
            await CartSavedItem.query()
                .count("* as c")
                .first()
                .then((r) => Number(r?.$extras.c)),
            1,
        );
    });

    test("moving back adds the line at today's price and empties the saved row", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const { token, lineId } = await guestLine(client, Number(product.id), 2);
        const saved = await client.post(`/api/v1/cart/items/${lineId}/save-for-later`).cookie("cart_token", token);
        const savedId = saved.body().data.saved_items[0].id as number;

        await Product.query().where("id", Number(product.id)).update({ regular_price: 800_000 });
        const listed = await client.get("/api/v1/cart").cookie("cart_token", token);
        assert.equal(listed.body().data.saved_items[0].price, 1_000_000);
        assert.equal(listed.body().data.saved_items[0].current_price, 800_000);

        const moved = await client.post(`/api/v1/cart/saved/${savedId}/move-to-cart`).cookie("cart_token", token);
        moved.assertStatus(200);
        moved.assertAgainstApiSpec();
        const cart = moved.body().data;
        assert.lengthOf(cart.saved_items, 0);
        assert.lengthOf(cart.items, 1);
        assert.equal(cart.items[0].price, 800_000);
        assert.equal(cart.items[0].quantity, 2);
    });

    test("moving back a sold-out product is refused and the row stays saved", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const { token, lineId } = await guestLine(client, Number(product.id), 1);
        const saved = await client.post(`/api/v1/cart/items/${lineId}/save-for-later`).cookie("cart_token", token);
        const savedId = saved.body().data.saved_items[0].id as number;
        await InventoryItem.query()
            .where("product_id", Number(product.id))
            .update({ stock_status: "outofstock", stock_quantity: 0 });

        const listed = await client.get("/api/v1/cart").cookie("cart_token", token);
        assert.include(listed.body().data.saved_items[0], { stock_status: "out_of_stock", purchasable: false });

        const moved = await client.post(`/api/v1/cart/saved/${savedId}/move-to-cart`).cookie("cart_token", token);
        moved.assertStatus(422);
        assert.equal(moved.body().errors[0].code, "E_OUT_OF_STOCK");
        assert.equal(
            await CartSavedItem.query()
                .where("id", savedId)
                .count("* as c")
                .first()
                .then((r) => Number(r?.$extras.c)),
            1,
        );
    });

    test("moving back more units than are left reports what can still be added", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const { token, lineId } = await guestLine(client, Number(product.id), 5);
        const saved = await client.post(`/api/v1/cart/items/${lineId}/save-for-later`).cookie("cart_token", token);
        const savedId = saved.body().data.saved_items[0].id as number;
        await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_quantity: 3 });

        const refused = await client.post(`/api/v1/cart/saved/${savedId}/move-to-cart`).cookie("cart_token", token);
        refused.assertStatus(422);
        assert.equal(refused.body().errors[0].code, "E_INSUFFICIENT_STOCK");
        assert.equal(refused.body().errors[0].available, 3);

        const partial = await client
            .post(`/api/v1/cart/saved/${savedId}/move-to-cart`)
            .cookie("cart_token", token)
            .json({ quantity: 3 });
        partial.assertStatus(200);
        assert.equal(partial.body().data.items[0].quantity, 3);
    });

    test("a saved row can be removed, and another cart's rows are 404", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const { token, lineId } = await guestLine(client, Number(product.id), 1);
        const saved = await client.post(`/api/v1/cart/items/${lineId}/save-for-later`).cookie("cart_token", token);
        const savedId = saved.body().data.saved_items[0].id as number;

        const stranger = await client.get("/api/v1/cart");
        const strangerToken = cartTokenFrom(stranger);
        const forbidden = await client.delete(`/api/v1/cart/saved/${savedId}`).cookie("cart_token", strangerToken);
        forbidden.assertStatus(404);

        const removed = await client.delete(`/api/v1/cart/saved/${savedId}`).cookie("cart_token", token);
        removed.assertStatus(200);
        removed.assertAgainstApiSpec();
        assert.lengthOf(removed.body().data.saved_items, 0);
    });

    test("a guest's saved list merges into the shopper's on sign-in", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const other = await createTaxableProduct({ regularPrice: 2_000_000 });
        const { user } = await createShopper();

        const own = await client
            .post("/api/v1/cart/items")
            .loginAs(user)
            .json({ product_id: Number(product.id), quantity: 1 });
        await client.post(`/api/v1/cart/items/${own.body().data.items[0].id}/save-for-later`).loginAs(user);

        const { token, lineId } = await guestLine(client, Number(product.id), 2);
        await client.post(`/api/v1/cart/items/${lineId}/save-for-later`).cookie("cart_token", token);
        const second = await client
            .post("/api/v1/cart/items")
            .cookie("cart_token", token)
            .json({ product_id: Number(other.id), quantity: 1 });
        await client.post(`/api/v1/cart/items/${second.body().data.items[0].id}/save-for-later`).cookie("cart_token", token);

        const merged = await client.get("/api/v1/cart").loginAs(user).cookie("cart_token", token);
        merged.assertStatus(200);
        merged.assertAgainstApiSpec();
        const saved = merged.body().data.saved_items as Array<{ product_id: number; quantity: number }>;
        assert.lengthOf(saved, 2);
        assert.equal(saved.find((row) => row.product_id === Number(product.id))?.quantity, 3);
        assert.equal(saved.find((row) => row.product_id === Number(other.id))?.quantity, 1);
    });
});
