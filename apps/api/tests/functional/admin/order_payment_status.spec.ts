import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import { PaymentAttemptStatus } from "#enums/payment_attempt_status";
import { UserFactory } from "#factories/user_factory";
import AdminAuditLog from "#models/admin_audit_log";
import Customer from "#models/customer";
import Order from "#models/order";
import OrderStatusHistory from "#models/order_status_history";
import PaymentAttempt from "#models/payment_attempt";
import { createTaxableProduct } from "#tests/helpers/cart";
import { checkoutWithMock, clickOutcome, followCallback, resetWithMockGateway } from "#tests/helpers/mock_psp";

/**
 * `payment_status` is the server's one answer to "has this order been paid?". The regression it
 * guards: offline gateways mark their attempt `verified` at checkout ("accepted, no callback will
 * come"), and the admin used to read that as paid. A COD order must stay `awaiting_collection`
 * (bank transfer `awaiting_transfer`) until the shop confirms receipt via `POST /mark-paid`.
 */

async function adminUser() {
    const admin = await UserFactory.apply("admin").create();
    await Customer.create({
        userId: admin.id,
        firstName: "Admin",
        lastName: "User",
        countryDefault: "IR",
        isPayingCustomer: false,
    });
    return admin;
}

async function orderByKey(orderKey: string): Promise<Order> {
    return Order.findByOrFail("order_key", orderKey);
}

test.group("Order payment_status", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
    });

    test("cash on delivery: verified attempt, on_hold order → awaiting_collection everywhere until marked paid", async ({
        client,
        assert,
    }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product, { gatewayCode: "cod" });
        assert.equal(submit.status, 200);
        const order = await orderByKey(submit.body.data.order_key);
        assert.equal(order.status, OrderStatus.OnHold);
        const attempt = await PaymentAttempt.query().where("order_id", Number(order.id)).firstOrFail();
        assert.equal(attempt.status, PaymentAttemptStatus.Verified, "offline attempts stay verified (reconcile relies on it)");
        assert.equal((submit.body.data as Record<string, unknown>).payment_status, "awaiting_collection");

        const detail = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        detail.assertStatus(200);
        detail.assertAgainstApiSpec();
        assert.equal(detail.body().data.payment_status, "awaiting_collection");
        assert.isNull(detail.body().data.date_paid_at);

        const list = await client.get("/api/v1/admin/orders").loginAs(admin);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const row = (list.body().data as Array<{ id: number; payment_status: string; refunded_total: number }>).find(
            (r) => r.id === Number(order.id),
        );
        assert.equal(row?.payment_status, "awaiting_collection");
        assert.equal(row?.refunded_total, 0);
    });

    test("bank transfer → awaiting_transfer", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product, { gatewayCode: "bank_transfer" });
        assert.equal(submit.status, 200);
        const order = await orderByKey(submit.body.data.order_key);
        const detail = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        detail.assertStatus(200);
        assert.equal(detail.body().data.payment_status, "awaiting_transfer");
    });

    test("mock PSP verified → paid; before the callback → awaiting_payment", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const order = await orderByKey(submit.body.data.order_key);

        const before = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        assert.equal(before.body().data.payment_status, "awaiting_payment");

        const click = await clickOutcome(client, submit.body.payment.redirect_url!, "success");
        await followCallback(client, click.location!);

        const after = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        after.assertStatus(200);
        after.assertAgainstApiSpec();
        assert.equal(after.body().data.status, "processing");
        assert.equal(after.body().data.payment_status, "paid");
    });

    test("mock PSP declined → failed", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const order = await orderByKey(submit.body.data.order_key);
        const click = await clickOutcome(client, submit.body.payment.redirect_url!, "cancel");
        await followCallback(client, click.location!);
        const after = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        assert.equal(after.body().data.payment_status, "failed");
    });

    test("refunds: part → partially_refunded, the rest → refunded", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product, { gatewayCode: "cod" });
        const order = await orderByKey(submit.body.data.order_key);
        (await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin)).assertStatus(200);
        const total = Number(order.grandTotal);

        const part = await client
            .post(`/api/v1/admin/orders/${order.id}/refunds`)
            .loginAs(admin)
            .json({ amount_minor: Math.floor(total / 4) });
        part.assertStatus(201);
        const partial = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        partial.assertAgainstApiSpec();
        assert.equal(partial.body().data.payment_status, "partially_refunded");
        assert.equal(partial.body().data.refunded_total, Math.floor(total / 4));

        const rest = await client
            .post(`/api/v1/admin/orders/${order.id}/refunds`)
            .loginAs(admin)
            .json({ amount_minor: total - Math.floor(total / 4) });
        rest.assertStatus(201);
        const full = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        assert.equal(full.body().data.status, "refunded");
        assert.equal(full.body().data.payment_status, "refunded");
    });

    test("the shopper's account order shows the same payment_status", async ({ client, assert }) => {
        const shopper = await UserFactory.create();
        const customer = await Customer.create({
            userId: shopper.id,
            firstName: "S",
            lastName: "T",
            countryDefault: "IR",
            isPayingCustomer: false,
        });
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product, { gatewayCode: "cod" });
        const order = await orderByKey(submit.body.data.order_key);
        order.customerId = customer.id;
        await order.save();

        const list = await client.get("/api/v1/account/orders").loginAs(shopper);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.equal(list.body().data[0].payment_status, "awaiting_collection");

        const detail = await client.get(`/api/v1/account/orders/${order.id}`).loginAs(shopper);
        detail.assertStatus(200);
        detail.assertAgainstApiSpec();
        assert.equal(detail.body().data.payment_status, "awaiting_collection");
    });
});

test.group("POST /api/v1/admin/orders/:id/mark-paid", (group) => {
    group.each.setup(async () => {
        await resetWithMockGateway();
    });

    test("cod: on_hold → processing, paid, history + audit with the actor; a repeat is a no-op", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product, { gatewayCode: "cod" });
        const order = await orderByKey(submit.body.data.order_key);

        const res = await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body().data;
        assert.equal(body.status, "processing");
        assert.equal(body.payment_status, "paid");
        assert.isNotNull(body.date_paid_at);

        const history = await OrderStatusHistory.query()
            .where("order_id", Number(order.id))
            .where("to_status", OrderStatus.Processing);
        assert.lengthOf(history, 1);
        assert.equal(Number(history[0].changedByUserId), Number(admin.id));
        assert.equal(history[0].reason, "payment.cod.received");
        const audits = await AdminAuditLog.query().where("action", "order.payment_received").where("entity_id", Number(order.id));
        assert.lengthOf(audits, 1);
        assert.equal(Number(audits[0].actorUserId), Number(admin.id));

        const again = await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        again.assertStatus(200);
        again.assertAgainstApiSpec();
        assert.equal(again.body().data.payment_status, "paid");
        assert.equal(again.body().data.date_paid_at, body.date_paid_at, "the paid stamp is not moved");
        const historyAfter = await OrderStatusHistory.query()
            .where("order_id", Number(order.id))
            .where("to_status", OrderStatus.Processing);
        assert.lengthOf(historyAfter, 1, "no second history row");
        const auditsAfter = await AdminAuditLog.query()
            .where("action", "order.payment_received")
            .where("entity_id", Number(order.id));
        assert.lengthOf(auditsAfter, 1, "no second audit row");
    });

    test("bank transfer: awaiting_transfer → paid", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product, { gatewayCode: "bank_transfer" });
        const order = await orderByKey(submit.body.data.order_key);
        const res = await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        res.assertStatus(200);
        assert.equal(res.body().data.payment_status, "paid");
    });

    test("refuses an online-gateway order awaiting payment", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product);
        const order = await orderByKey(submit.body.data.order_key);
        const res = await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        res.assertStatus(422);
        assert.equal(res.body().errors[0].rule, "offline_payment_method_required");
        await order.refresh();
        assert.equal(order.status, OrderStatus.Pending);
    });

    test("refuses a cancelled cod order", async ({ client, assert }) => {
        const admin = await adminUser();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const submit = await checkoutWithMock(client, product, { gatewayCode: "cod" });
        const order = await orderByKey(submit.body.data.order_key);
        (
            await client.post(`/api/v1/admin/orders/${order.id}/status`).loginAs(admin).json({ to_status: "cancelled" })
        ).assertStatus(200);
        const detail = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(admin);
        assert.equal(detail.body().data.payment_status, "cancelled");
        const res = await client.post(`/api/v1/admin/orders/${order.id}/mark-paid`).loginAs(admin);
        res.assertStatus(422);
        assert.equal(res.body().errors[0].rule, "order_not_awaiting_payment");
    });

    test("404 for an unknown order", async ({ client }) => {
        const admin = await adminUser();
        const res = await client.post("/api/v1/admin/orders/999999/mark-paid").loginAs(admin);
        res.assertStatus(404);
    });

    test("requires admin role", async ({ client }) => {
        const shopper = await UserFactory.create();
        const res = await client.post("/api/v1/admin/orders/1/mark-paid").loginAs(shopper);
        res.assertStatus(403);
    });

    test("requires authentication", async ({ client }) => {
        const res = await client.post("/api/v1/admin/orders/1/mark-paid");
        res.assertStatus(401);
    });
});
