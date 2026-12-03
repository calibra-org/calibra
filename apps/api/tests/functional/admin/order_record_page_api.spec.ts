import { test } from "@japa/runner";

import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import InventoryItem from "#models/inventory_item";
import Order from "#models/order";
import OrderLineItem from "#models/order_line_item";
import OrderNote from "#models/order_note";
import { createTaxableProduct } from "#tests/helpers/cart";
import { checkoutWithMock, resetWithMockGateway } from "#tests/helpers/mock_psp";

/**
 * What the admin order page reads beyond the shared record-page facts (`apps/admin/docs/detail-pages.md`
 * §3.3 / §3.6): who did each thing (history, notes, refunds), the hand-confirmed payment's reference,
 * the gateway's refund answer, and a refund that carries both its total and the lines that went back.
 */

async function adminUser(displayName = "Maryam") {
    const admin = await UserFactory.apply("admin").merge({ displayName }).create();
    await Customer.create({
        userId: admin.id,
        firstName: "Admin",
        lastName: "User",
        countryDefault: "IR",
        isPayingCustomer: false,
    });
    return admin;
}

async function codOrder(client: Parameters<typeof checkoutWithMock>[0], quantity = 2): Promise<Order> {
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const submit = await checkoutWithMock(client, product, { gatewayCode: "cod", quantity });
    return Order.findByOrFail("order_key", submit.body.data.order_key);
}

test.group("Order record page API", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
    });

    test("history rows carry their actor; mark-paid's reference is on the order", async ({ client, assert }) => {
        const admin = await adminUser();
        const order = await codOrder(client);

        const paid = await client
            .post(`/api/v1/admin/orders/${order.id}/mark-paid`)
            .loginAs(admin)
            .json({ reference: "BANK-77", paid_at: "2026-12-01T10:00:00Z" });
        paid.assertStatus(200);

        const res = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.manual_payment.reference, "BANK-77");
        assert.equal(data.manual_payment.paid_at, "2026-12-01T10:00:00.000Z");
        const history = data.status_history as {
            to_status: string;
            actor: { kind: string; id: number | null; name: string | null };
        }[];
        const byOwner = history.find((row) => row.to_status === "processing");
        assert.deepEqual(byOwner?.actor, { kind: "user", id: Number(admin.id), name: "Maryam" });
        const placed = history[0];
        assert.equal(placed?.actor.kind, "system");
        assert.isNull(placed?.actor.name);
    });

    test("an order with no hand-confirmed payment answers manual_payment null", async ({ client, assert }) => {
        const admin = await adminUser();
        const order = await codOrder(client);
        const res = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        res.assertStatus(200);
        assert.isNull(res.body().data.manual_payment);
    });

    test("notes carry their author as the actor and no source when typed", async ({ client, assert }) => {
        const admin = await adminUser("Reza");
        const order = await codOrder(client);

        const created = await client
            .post(`/api/v1/admin/orders/${order.id}/notes`)
            .loginAs(admin)
            .json({ body: "Called the customer", visibility: "internal" });
        created.assertStatus(201);
        assert.deepEqual(created.body().data.actor, { kind: "user", id: Number(admin.id), name: "Reza" });
        assert.isNull(created.body().data.source);

        const list = await client.get(`/api/v1/admin/orders/${order.id}/notes`).loginAs(admin);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.equal(list.body().data[0].actor.name, "Reza");
    });

    test("a refund with an amount and lines books the amount, records the lines and restocks only them", async ({
        client,
        assert,
    }) => {
        const admin = await adminUser();
        const order = await codOrder(client, 3);
        await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        const line = await OrderLineItem.query().where("order_id", Number(order.id)).firstOrFail();
        const stockBefore = await InventoryItem.query().where("product_id", Number(line.productId)).firstOrFail();

        const res = await client
            .post(`/api/v1/admin/orders/${order.id}/refunds`)
            .loginAs(admin)
            .json({
                amount_minor: 1_200_000,
                line_items: [{ order_line_item_id: Number(line.id), quantity: 1, refund_amount_minor: 1_000_000 }],
                reason: "Damaged",
                restock_requested: true,
            });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const refund = res.body().data;
        assert.equal(refund.amount_minor, 1_200_000);
        assert.lengthOf(refund.line_items, 1);
        assert.equal(refund.line_items[0].quantity, 1);
        assert.deepEqual(refund.refunded_by, { kind: "user", id: Number(admin.id), name: "Maryam" });
        assert.isFalse(refund.gateway_refund.ok, "cash on delivery has no PSP to refund through");

        const stockAfter = await InventoryItem.query().where("product_id", Number(line.productId)).firstOrFail();
        assert.equal(Number(stockAfter.stockQuantity), Number(stockBefore.stockQuantity) + 1);

        const notes = await OrderNote.query().where("order_id", Number(order.id));
        assert.lengthOf(notes, 0, "the refund is its own activity record; no English note is written beside it");

        const list = await client.get(`/api/v1/admin/orders/${order.id}/refunds`).loginAs(admin);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.equal(list.body().data[0].refunded_by.name, "Maryam");
    });

    test("a refund with neither an amount nor lines is refused", async ({ client, assert }) => {
        const admin = await adminUser();
        const order = await codOrder(client);
        await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        const res = await client.post(`/api/v1/admin/orders/${order.id}/refunds`).loginAs(admin).json({ reason: "x" });
        res.assertStatus(422);
        assert.include(JSON.stringify(res.body()), "E_REFUND_INPUT_INVALID");
    });
});
