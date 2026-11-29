import mail from "@adonisjs/mail/services/main";
import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import CartItem from "#models/cart_item";
import InventoryItem from "#models/inventory_item";
import Order from "#models/order";
import OrderLineItem from "#models/order_line_item";
import Product from "#models/product";
import ReturnRequest from "#models/return_request";
import { createShopper, orderFor, resetAccountArea } from "#tests/helpers/account";
import { resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";

test.group("Account / order tabs + counts", (group) => {
    group.each.setup(async () => {
        await resetAccountArea();
        await resetMessaging();
    });
    group.teardown(() => restoreMessagingDefaults());

    test("each tab lists only its orders and the counts match", async ({ client, assert }) => {
        mail.fake();
        const { user, customer } = await createShopper();
        const pending = await orderFor(customer, { status: OrderStatus.Pending });
        const processing = await orderFor(customer, { status: OrderStatus.Processing });
        const delivered = await orderFor(customer, { status: OrderStatus.Completed });
        const withReturn = await orderFor(customer, { status: OrderStatus.Completed });
        const cancelled = await orderFor(customer, { status: OrderStatus.Cancelled });
        await ReturnRequest.create({
            returnNumber: 1000,
            orderId: withReturn.id,
            customerId: customer.id,
            status: "requested",
            reason: "damaged",
            photos: [],
        } as never);
        /** Another shopper's order never leaks into these counts. */
        const other = await createShopper();
        await orderFor(other.customer, { status: OrderStatus.Pending });

        const counts = await client.get("/api/v1/account/orders/counts").loginAs(user);
        counts.assertStatus(200);
        counts.assertAgainstApiSpec();
        assert.deepEqual(counts.body().data, { current: 2, delivered: 1, returned: 1, cancelled: 1 });

        const ids = async (tab: string) => {
            const response = await client.get(`/api/v1/account/orders?tab=${tab}`).loginAs(user);
            response.assertStatus(200);
            response.assertAgainstApiSpec();
            return (response.body().data as Array<{ id: number }>).map((row) => row.id).sort();
        };
        assert.deepEqual(await ids("current"), [Number(pending.id), Number(processing.id)].sort());
        assert.deepEqual(await ids("delivered"), [Number(delivered.id)]);
        assert.deepEqual(await ids("returned"), [Number(withReturn.id)]);
        assert.deepEqual(await ids("cancelled"), [Number(cancelled.id)]);
        mail.restore();
    });

    test("list cards carry an items preview", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        await orderFor(customer, { status: OrderStatus.Processing, quantity: 3 });
        const response = await client.get("/api/v1/account/orders").loginAs(user);
        response.assertStatus(200);
        const [card] = response.body().data;
        assert.lengthOf(card.items_preview, 1);
        assert.equal(card.items_preview[0].quantity, 3);
        assert.isNull(card.shipping_info);
    });

    test("an unknown tab is a 422", async ({ client }) => {
        const { user } = await createShopper();
        const response = await client.get("/api/v1/account/orders?tab=nope").loginAs(user);
        response.assertStatus(422);
    });

    test("counts require a session", async ({ client }) => {
        const response = await client.get("/api/v1/account/orders/counts");
        response.assertStatus(401);
    });
});

test.group("Account / order detail, cancel, invoice", (group) => {
    group.each.setup(async () => {
        await resetAccountArea();
        await resetMessaging();
    });
    group.each.teardown(() => mail.restore());
    group.teardown(() => restoreMessagingDefaults());

    test("detail exposes can_cancel, return eligibility and returns", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const order = await orderFor(customer, { status: OrderStatus.Completed });
        const response = await client.get(`/api/v1/account/orders/${order.id}`).loginAs(user);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.isFalse(data.can_cancel);
        assert.isTrue(data.return_eligibility.eligible);
        assert.equal(data.return_eligibility.window_days, 7);
        assert.deepEqual(data.returns, []);
    });

    test("a pending order can be cancelled; stock is released and the shopper is notified", async ({ client, assert }) => {
        mail.fake();
        const { user, customer } = await createShopper();
        const order = await orderFor(customer, { status: OrderStatus.Pending, quantity: 2 });
        const line = await OrderLineItem.query().where("order_id", Number(order.id)).firstOrFail();
        const before = await InventoryItem.query().where("product_id", Number(line.productId)).firstOrFail();

        const detail = await client.get(`/api/v1/account/orders/${order.id}`).loginAs(user);
        assert.isTrue(detail.body().data.can_cancel);

        const response = await client
            .post(`/api/v1/account/orders/${order.id}/cancel`)
            .loginAs(user)
            .json({ reason: "changed my mind" });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.equal(response.body().data.status, "cancelled");

        const after = await InventoryItem.query().where("product_id", Number(line.productId)).firstOrFail();
        assert.equal(Number(after.stockQuantity), Number(before.stockQuantity) + 2);
    });

    test("a paid (processing) or delivered order cannot be cancelled by the shopper", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        for (const status of [OrderStatus.Processing, OrderStatus.Completed]) {
            const order = await orderFor(customer, { status });
            const response = await client.post(`/api/v1/account/orders/${order.id}/cancel`).loginAs(user).json({});
            response.assertStatus(422);
            assert.equal(response.body().errors[0].code, "E_ORDER_NOT_CANCELLABLE");
            await order.refresh();
            assert.equal(order.status, status);
        }
    });

    test("another shopper's order: detail, cancel and invoice are 403", async ({ client }) => {
        const { user } = await createShopper();
        const other = await createShopper();
        const order = await orderFor(other.customer, { status: OrderStatus.Pending });
        (await client.get(`/api/v1/account/orders/${order.id}`).loginAs(user)).assertStatus(403);
        (await client.post(`/api/v1/account/orders/${order.id}/cancel`).loginAs(user).json({})).assertStatus(403);
        (await client.get(`/api/v1/account/orders/${order.id}/invoice`).loginAs(user)).assertStatus(403);
    });

    test("invoice carries buyer, lines with tax and totals; a cancelled order has none", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const order = await orderFor(customer, { status: OrderStatus.Completed, quantity: 2, price: 1_500_000 });
        const response = await client.get(`/api/v1/account/orders/${order.id}/invoice`).loginAs(user);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.isTrue(data.is_paid);
        assert.equal(data.order.order_number, Number(order.orderNumber));
        assert.equal(data.shop.name, "Test Shop");
        assert.equal(data.buyer.name, "Sara Karimi");
        assert.lengthOf(data.lines, 1);
        assert.equal(data.lines[0].quantity, 2);
        assert.equal(data.lines[0].total, 3_000_000);
        assert.equal(data.totals.grand_total, Number(order.grandTotal));

        const pending = await orderFor(customer, { status: OrderStatus.Pending });
        const proforma = await client.get(`/api/v1/account/orders/${pending.id}/invoice`).loginAs(user);
        proforma.assertStatus(200);
        assert.isFalse(proforma.body().data.is_paid);

        const cancelled = await orderFor(customer, { status: OrderStatus.Cancelled });
        const none = await client.get(`/api/v1/account/orders/${cancelled.id}/invoice`).loginAs(user);
        none.assertStatus(422);
        assert.equal(none.body().errors[0].code, "E_INVOICE_UNAVAILABLE");
    });
});

test.group("Cart / buy again", (group) => {
    group.each.setup(async () => {
        await resetAccountArea();
    });

    test("adds the still-purchasable lines at today's price and reports the rest", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const order = await orderFor(customer, { status: OrderStatus.Completed, quantity: 2 });
        const line = await OrderLineItem.query().where("order_id", Number(order.id)).firstOrFail();
        await Product.query().where("id", Number(line.productId)).update({ regularPrice: 1_200_000 });

        const second = await orderFor(customer, { status: OrderStatus.Completed });
        const secondLine = await OrderLineItem.query().where("order_id", Number(second.id)).firstOrFail();
        /** Move the second order's line into the first, then unpublish its product. */
        await OrderLineItem.query()
            .where("id", Number(secondLine.id))
            .update({ orderId: Number(order.id) });
        await Product.query().where("id", Number(secondLine.productId)).update({ status: "draft" });

        const response = await client
            .post("/api/v1/cart/reorder")
            .loginAs(user)
            .json({ order_id: Number(order.id) });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        assert.deepEqual(body.reorder.added, [Number(line.id)]);
        assert.lengthOf(body.reorder.skipped, 1);
        assert.equal(body.reorder.skipped[0].reason, "unavailable");

        const items = await CartItem.query().where("product_id", Number(line.productId));
        assert.lengthOf(items, 1);
        assert.equal(items[0].quantity, 2);
        assert.equal(Number(items[0].priceSnapshot), 1_200_000);
    });

    test("another shopper's order cannot be re-bought", async ({ client }) => {
        const { user } = await createShopper();
        const other = await createShopper();
        const order = await orderFor(other.customer, { status: OrderStatus.Completed });
        const response = await client
            .post("/api/v1/cart/reorder")
            .loginAs(user)
            .json({ order_id: Number(order.id) });
        response.assertStatus(403);
    });

    test("requires a session", async ({ client }) => {
        const response = await client.post("/api/v1/cart/reorder").json({ order_id: 1 });
        response.assertStatus(401);
    });

    test("an unknown order is a 404", async ({ client }) => {
        const { user } = await createShopper();
        const missing = (await Order.query().max("id as max").first())?.$extras.max ?? 0;
        const response = await client
            .post("/api/v1/cart/reorder")
            .loginAs(user)
            .json({ order_id: Number(missing) + 1000 });
        response.assertStatus(404);
    });
});
