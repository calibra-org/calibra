import { test } from "@japa/runner";

import InventoryItem from "#models/inventory_item";
import Product from "#models/product";
import { createTaxableProduct, createVariation, resetWithFoundation } from "#tests/helpers/cart";

function tokenFromResponse(response: { cookie(name: string): { value: unknown } | undefined }): string {
    const cookie = response.cookie("cart_token");
    if (!cookie || typeof cookie.value !== "string") {
        throw new Error("expected cart_token cookie on response");
    }
    return cookie.value;
}

test.group("POST /api/v1/cart/items", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
    });

    test("adds a new line and returns the cart envelope", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const response = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        assert.equal(body.data.items.length, 1);
        assert.equal(body.data.items[0].product_id, Number(product.id));
        assert.equal(body.data.items[0].quantity, 1);
        assert.equal(body.data.items[0].price, 1_000_000);
    });

    test("adding same SKU twice increments quantity (no duplicate row)", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });

        const first = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        const token = tokenFromResponse(first);

        const second = await client
            .post("/api/v1/cart/items")
            .cookie("cart_token", token)
            .json({ product_id: Number(product.id), quantity: 2 });

        second.assertStatus(200);
        second.assertAgainstApiSpec();
        const body = second.body();
        assert.equal(body.data.items.length, 1);
        assert.equal(body.data.items[0].quantity, 3);
    });

    test("PATCH quantity=0 removes the line", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const added = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 2 });
        const token = tokenFromResponse(added);
        const lineId = added.body().data.items[0].id;

        const patched = await client.patch(`/api/v1/cart/items/${lineId}`).cookie("cart_token", token).json({ quantity: 0 });
        patched.assertStatus(200);
        patched.assertAgainstApiSpec();
        assert.equal(patched.body().data.items.length, 0);
    });

    test("DELETE removes a single line", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const added = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 2 });
        const token = tokenFromResponse(added);
        const lineId = added.body().data.items[0].id;

        const deleted = await client.delete(`/api/v1/cart/items/${lineId}`).cookie("cart_token", token);
        deleted.assertStatus(200);
        deleted.assertAgainstApiSpec();
        assert.equal(deleted.body().data.items.length, 0);
    });

    test("DELETE /items clears the entire cart", async ({ client, assert }) => {
        const a = await createTaxableProduct({ regularPrice: 1_000_000 });
        const b = await createTaxableProduct({ regularPrice: 2_000_000 });
        const seeded = await client.post("/api/v1/cart/items").json({ product_id: Number(a.id), quantity: 1 });
        const token = tokenFromResponse(seeded);
        await client
            .post("/api/v1/cart/items")
            .cookie("cart_token", token)
            .json({ product_id: Number(b.id), quantity: 1 });

        const cleared = await client.delete("/api/v1/cart/items").cookie("cart_token", token);
        cleared.assertStatus(200);
        cleared.assertAgainstApiSpec();
        assert.equal(cleared.body().data.items.length, 0);
    });

    test("variable product without variation_id is rejected with 422", async ({ client }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000, type: "variable" });
        const response = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        response.assertStatus(422);
    });

    test("a variation that doesn't belong to the product is rejected", async ({ client }) => {
        const parent = await createTaxableProduct({ regularPrice: 1_000_000, type: "variable" });
        const stranger = await createTaxableProduct({ regularPrice: 1_500_000, type: "variable" });
        const variation = await createVariation(stranger, 1_500_000);
        const response = await client
            .post("/api/v1/cart/items")
            .json({ product_id: Number(parent.id), variation_id: Number(variation.id), quantity: 1 });
        response.assertStatus(422);
    });

    test("sold_individually=true caps quantity at 1", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 5_000_000, soldIndividually: true });
        const response = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 4 });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(response.body().data.items[0].quantity, 1);

        const token = tokenFromResponse(response);
        const again = await client
            .post("/api/v1/cart/items")
            .cookie("cart_token", token)
            .json({ product_id: Number(product.id), quantity: 3 });
        again.assertStatus(200);
        again.assertAgainstApiSpec();
        assert.equal(again.body().data.items[0].quantity, 1);
    });

    test("out-of-stock products return 422", async ({ client }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_status: "outofstock" });
        const response = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        response.assertStatus(422);
    });
});

test.group("cart line availability", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
    });

    test("lines carry live stock, cap, current price and purchasability", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_quantity: 4 });
        const response = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 2 });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const line = response.body().data.items[0];
        assert.equal(line.stock_status, "in_stock");
        assert.equal(line.max_quantity, 4);
        assert.equal(line.current_price, 1_000_000);
        assert.isTrue(line.purchasable);
    });

    test("adding more units than are left is refused with the available count", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_quantity: 3 });
        const first = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 2 });
        first.assertStatus(200);
        const token = tokenFromResponse(first);

        const over = await client
            .post("/api/v1/cart/items")
            .cookie("cart_token", token)
            .json({ product_id: Number(product.id), quantity: 2 });
        over.assertStatus(422);
        assert.equal(over.body().errors[0].code, "E_INSUFFICIENT_STOCK");
        assert.equal(over.body().errors[0].available, 3);
    });

    test("a large stock never shows through the cart: max_quantity and the add guard stop at the public cap", async ({
        client,
        assert,
    }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_quantity: 48 });
        const added = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        added.assertStatus(200);
        added.assertAgainstApiSpec();
        assert.equal(added.body().data.items[0].max_quantity, 20);
        const token = tokenFromResponse(added);
        const lineId = added.body().data.items[0].id;

        const probe = await client.patch(`/api/v1/cart/items/${lineId}`).cookie("cart_token", token).json({ quantity: 21 });
        probe.assertStatus(422);
        assert.equal(probe.body().errors[0].code, "E_INSUFFICIENT_STOCK");
        assert.equal(probe.body().errors[0].available, 20);
        const ok = await client.patch(`/api/v1/cart/items/${lineId}`).cookie("cart_token", token).json({ quantity: 20 });
        ok.assertStatus(200);
        assert.equal(ok.body().data.items[0].max_quantity, 20);
    });

    test("PATCH above the stock is refused; lowering an over-stock line is allowed", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const added = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 5 });
        const token = tokenFromResponse(added);
        const lineId = added.body().data.items[0].id;
        await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_quantity: 2 });

        const raised = await client.patch(`/api/v1/cart/items/${lineId}`).cookie("cart_token", token).json({ quantity: 6 });
        raised.assertStatus(422);
        assert.equal(raised.body().errors[0].code, "E_INSUFFICIENT_STOCK");
        assert.equal(raised.body().errors[0].available, 2);

        const shown = await client.get("/api/v1/cart").cookie("cart_token", token);
        shown.assertStatus(200);
        shown.assertAgainstApiSpec();
        assert.equal(shown.body().data.items[0].quantity, 5);
        assert.equal(shown.body().data.items[0].max_quantity, 2);

        const lowered = await client.patch(`/api/v1/cart/items/${lineId}`).cookie("cart_token", token).json({ quantity: 2 });
        lowered.assertStatus(200);
        lowered.assertAgainstApiSpec();
        assert.equal(lowered.body().data.items[0].quantity, 2);
    });

    test("a repriced, unpublished or sold-out product is flagged on the line", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const added = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        const token = tokenFromResponse(added);

        await Product.query().where("id", Number(product.id)).update({ regular_price: 1_200_000 });
        const repriced = await client.get("/api/v1/cart").cookie("cart_token", token);
        repriced.assertAgainstApiSpec();
        assert.equal(repriced.body().data.items[0].price, 1_000_000);
        assert.equal(repriced.body().data.items[0].current_price, 1_200_000);
        assert.isTrue(repriced.body().data.items[0].purchasable);

        await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_status: "outofstock" });
        const soldOut = await client.get("/api/v1/cart").cookie("cart_token", token);
        assert.equal(soldOut.body().data.items[0].stock_status, "out_of_stock");
        assert.equal(soldOut.body().data.items[0].max_quantity, 0);
        assert.isFalse(soldOut.body().data.items[0].purchasable);

        await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_status: "instock" });
        await Product.query().where("id", Number(product.id)).update({ status: "draft" });
        const unpublished = await client.get("/api/v1/cart").cookie("cart_token", token);
        unpublished.assertAgainstApiSpec();
        assert.isFalse(unpublished.body().data.items[0].purchasable);

        const lineId = unpublished.body().data.items[0].id;
        const patched = await client.patch(`/api/v1/cart/items/${lineId}`).cookie("cart_token", token).json({ quantity: 2 });
        patched.assertStatus(422);
        assert.equal(patched.body().errors[0].code, "E_PRODUCT_UNAVAILABLE");
    });
});
