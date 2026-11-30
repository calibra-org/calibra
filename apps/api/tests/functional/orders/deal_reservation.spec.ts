import cache from "@adonisjs/cache/services/main";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import Deal from "#models/deal";
import OrderLineItem from "#models/order_line_item";
import PaymentGateway from "#models/payment_gateway";
import type Product from "#models/product";
import { orderStateMachine } from "#services/order_state_machine";
import { createTaxableProduct } from "#tests/helpers/cart";
import { createDeal } from "#tests/helpers/deals";
import { iranRegionId, makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";

/**
 * Deals through the money paths: the cart prices at the deal price and refuses more than the
 * per-order limit; placing the order reserves the cap (row-locked conditional update, so two
 * orders can never overshoot), and a cancel or failed payment gives the units back.
 */

function tokenFrom(response: { cookie(name: string): { value: unknown } | undefined }): string {
    const cookie = response.cookie("cart_token");
    if (!cookie || typeof cookie.value !== "string") throw new Error("expected cart_token");
    return cookie.value;
}

async function readyCart(client: ApiClient, product: Product, quantity: number): Promise<string> {
    const regionId = await iranRegionId();
    const gateway = await PaymentGateway.findByOrFail("code", "cod");
    const added = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity });
    added.assertStatus(200);
    const token = tokenFrom(added);
    await client
        .post("/api/v1/cart/customer")
        .cookie("cart_token", token)
        .json({ country: "IR", region_id: regionId, postcode: "1234567890" });
    await client
        .put("/api/v1/checkout")
        .cookie("cart_token", token)
        .json({
            billing_address: {
                first_name: "S",
                last_name: "T",
                address_line_1: "Vali-Asr 1",
                city: "Tehran",
                country: "IR",
                region_id: regionId,
                postcode: "1234567890",
                phone: "+989121234567",
                email: "t@example.test",
            },
            payment_gateway_id: Number(gateway.id),
        });
    return token;
}

async function sold(deal: Deal): Promise<number> {
    await deal.refresh();
    return deal.quantitySold;
}

test.group("Deals through cart and checkout", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await cache.clear();
    });

    test("the cart captures the deal price and reports the per-order limit", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000, salePrice: 900_000 });
        await createDeal(product, { dealPrice: 700_000, perOrderLimit: 2 });
        const response = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 2 });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const line = response.body().data.items[0];
        assert.equal(line.price, 700_000);
        assert.equal(line.current_price, 700_000);
        assert.deepEqual(line.deal_limit, { quantity: 2, reason: "per_order_limit" });
    });

    test("the cart refuses more than the per-order limit, on add and on update", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await createDeal(product, { dealPrice: 700_000, perOrderLimit: 2 });

        const tooMany = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 3 });
        tooMany.assertStatus(422);
        assert.equal(tooMany.body().errors[0].code, "E_DEAL_ORDER_LIMIT");
        assert.equal(tooMany.body().errors[0].limit, 2);

        const added = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 2 });
        const token = tokenFrom(added);
        const lineId = added.body().data.items[0].id;
        const bump = await client.patch(`/api/v1/cart/items/${lineId}`).cookie("cart_token", token).json({ quantity: 3 });
        bump.assertStatus(422);
        assert.equal(bump.body().errors[0].code, "E_DEAL_ORDER_LIMIT");
        const again = await client
            .post("/api/v1/cart/items")
            .cookie("cart_token", token)
            .json({ product_id: Number(product.id), quantity: 1 });
        again.assertStatus(422);
    });

    test("the cart refuses more than the units left under the cap", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await createDeal(product, { dealPrice: 700_000, quantityCap: 10, quantitySold: 8 });
        const response = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 3 });
        response.assertStatus(422);
        assert.equal(response.body().errors[0].code, "E_DEAL_REMAINING");
        assert.equal(response.body().errors[0].limit, 2);
    });

    test("placing the order reserves the cap and stamps the line; cancelling releases it", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const deal = await createDeal(product, { dealPrice: 700_000, quantityCap: 10 });
        const token = await readyCart(client, product, 2);

        const submit = await client
            .post("/api/v1/checkout/submit")
            .cookie("cart_token", token)
            .header("Idempotency-Key", "deal-1");
        submit.assertStatus(200);
        submit.assertAgainstApiSpec();
        assert.equal(await sold(deal), 2);
        const line = await OrderLineItem.query().where("product_id", Number(product.id)).firstOrFail();
        assert.equal(Number(line.dealId), Number(deal.id));
        assert.equal(Number(line.priceSnapshot), 700_000);

        const { default: Order } = await import("#models/order");
        const order = await Order.findOrFail(line.orderId);
        await orderStateMachine.transition(order, OrderStatus.Cancelled);
        assert.equal(await sold(deal), 0);
    });

    test("a failed payment releases the units; the pay-link retry reserves them again", async ({ assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const deal = await createDeal(product, { dealPrice: 700_000, quantityCap: 3 });
        const order = await makeDraftOrder({ productId: Number(product.id), quantity: 2, price: 700_000 });
        await OrderLineItem.query()
            .where("order_id", Number(order.id))
            .update({ deal_id: Number(deal.id) });

        await orderStateMachine.transition(order, OrderStatus.Pending);
        assert.equal(await sold(deal), 2);
        await orderStateMachine.transition(order, OrderStatus.Failed);
        assert.equal(await sold(deal), 0);
        await orderStateMachine.transition(order, OrderStatus.Pending);
        assert.equal(await sold(deal), 2);
    });

    test("two concurrent orders for the last units: one reserves, one is refused, never past the cap", async ({ assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const deal = await createDeal(product, { dealPrice: 700_000, quantityCap: 3, quantitySold: 1 });
        const orders = await Promise.all([
            makeDraftOrder({ productId: Number(product.id), quantity: 2, price: 700_000 }),
            makeDraftOrder({ productId: Number(product.id), quantity: 2, price: 700_000 }),
        ]);
        await OrderLineItem.query()
            .whereIn(
                "order_id",
                orders.map((o) => Number(o.id)),
            )
            .update({ deal_id: Number(deal.id) });

        const results = await Promise.allSettled(orders.map((order) => orderStateMachine.transition(order, OrderStatus.Pending)));
        assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
        const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
        assert.equal((rejected.reason as { code?: string }).code, "E_DEAL_SOLD_OUT");
        assert.equal(await sold(deal), 3);
    });

    test("once the cap runs out the product is back at its normal price and a captured line is repriced", async ({
        client,
        assert,
    }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const deal = await createDeal(product, { dealPrice: 700_000, quantityCap: 2 });
        const added = await client.post("/api/v1/cart/items").json({ product_id: Number(product.id), quantity: 1 });
        const token = tokenFrom(added);
        assert.equal(added.body().data.items[0].price, 700_000);

        deal.quantitySold = 2;
        await deal.save();

        const cart = await client.get("/api/v1/cart").cookie("cart_token", token);
        cart.assertAgainstApiSpec();
        const line = cart.body().data.items[0];
        assert.equal(line.price, 700_000, "the captured price is kept");
        assert.equal(line.current_price, 1_000_000, "today's price is the normal one");
        assert.isNull(line.deal_limit);
    });

    test("submit refuses a deal-priced line whose deal ran out since (price drift 409)", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const deal = await createDeal(product, { dealPrice: 700_000, quantityCap: 2 });
        const token = await readyCart(client, product, 1);
        deal.quantitySold = 2;
        await deal.save();
        const submit = await client
            .post("/api/v1/checkout/submit")
            .cookie("cart_token", token)
            .header("Idempotency-Key", "deal-2");
        submit.assertStatus(409);
        assert.equal(submit.body().errors?.[0]?.code ?? submit.body().code, "E_PRICE_CHANGED");
        assert.equal(await sold(deal), 2);
    });
});
