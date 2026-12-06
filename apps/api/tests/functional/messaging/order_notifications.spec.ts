import emitter from "@adonisjs/core/services/emitter";
import db from "@adonisjs/lucid/services/db";
import mail from "@adonisjs/mail/services/main";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { UserFactory } from "#factories/user_factory";
import { NotificationMail } from "#mails/notification_mail";
import Customer from "#models/customer";
import Order from "#models/order";
import OrderAddress from "#models/order_address";
import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import { createTaxableProduct } from "#tests/helpers/cart";
import {
    clearTenantSettings,
    deliveries,
    resetMessaging,
    restoreMessagingDefaults,
    setTenantSetting,
} from "#tests/helpers/messaging";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

interface Fixture {
    admin: Awaited<ReturnType<typeof UserFactory.create>>;
    order: Order;
    phone: string;
    email: string;
}

/** An admin + a draft order with a billing email and phone, owned by a shopper with `locale`. */
async function fixture(opts: { locale?: string; phone?: string } = {}): Promise<Fixture> {
    const admin = await UserFactory.apply("owner").create();
    const shopperUser = await UserFactory.merge({ locale: opts.locale ?? "fa" }).create();
    const customer = await Customer.create({
        userId: shopperUser.id,
        firstName: "Sara",
        lastName: "K",
        countryDefault: "IR",
        isPayingCustomer: false,
    });
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const order = await makeDraftOrder({
        customerId: Number(customer.id),
        productId: Number(product.id),
        quantity: 1,
        price: 1_000_000,
    });
    const phone = opts.phone ?? "09121110300";
    const email = "sara@example.com";
    order.billingEmail = email;
    await order.save();
    await OrderAddress.create({
        tenantId: TEST_TENANT_ID,
        orderId: order.id,
        kind: "billing",
        firstName: "Sara",
        lastName: "K",
        addressLine1: "Valiasr 1",
        city: "Tehran",
        country: "IR",
        phone,
        email,
    } as never);
    return { admin, order, phone, email };
}

async function transition(client: ApiClient, f: Fixture, to: string) {
    /** The status endpoint moves only paid orders to processing: stamp the payment as a PSP verify would. */
    if (to === "processing") {
        await f.order.refresh();
        f.order.datePaidAt = DateTime.utc();
        await f.order.save();
    }
    const res = await client.post(`/api/v1/admin/orders/${f.order.id}/status`).loginAs(f.admin).json({ to_status: to });
    res.assertStatus(200);
}

test.group("Messaging / order notifications", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await resetMessaging();
        await clearTenantSettings("notifications");
    });
    group.each.teardown(() => mail.restore());
    group.teardown(() => restoreMessagingDefaults());

    test("order placed → shopper SMS + RTL email; owner email only when toggled on", async ({ client, assert }) => {
        const { mails } = mail.fake();
        const f = await fixture();
        await transition(client, f, "pending");

        const sms = mockSmsGateway.list({ phone: f.phone })[0];
        assert.include(sms.text, `سفارش ${f.order.orderNumber} ثبت شد`);
        const rows = await deliveries({ type: "order_placed" });
        assert.sameMembers(
            rows.map((r) => `${r.channel}:${r.status}`),
            ["sms:sent", "email:sent"],
        );
        mails.assertSent(NotificationMail, (message) => message.subject === `سفارش ${f.order.orderNumber} ثبت شد`);
        const sent = mails.sent()[0] as NotificationMail;
        assert.equal(sent.to, f.email);
        assert.include(sent.html, 'dir="rtl"');
        assert.lengthOf(await deliveries({ type: "owner_new_order" }), 0);
    });

    test("owner new-order email goes out once the toggle is on, linking the order on the single admin host", async ({
        client,
        assert,
    }) => {
        const { mails } = mail.fake();
        await setTenantSetting("notifications", "owner_new_order_email", true, "boolean");
        const f = await fixture();
        await transition(client, f, "pending");
        const [owner] = await deliveries({ type: "owner_new_order" });
        assert.equal(owner.channel, "email");
        assert.equal(owner.status, "sent");
        const shop = await db
            .connection("postgres_admin")
            .from("tenants")
            .where("id", TEST_TENANT_ID)
            .select("slug")
            .firstOrFail();
        const link = `https://admin.raayti.test/${shop.slug}/orders/${f.order.id}`;
        assert.isTrue(mails.sent().some((message) => (message as NotificationMail).html?.includes(link)));
    });

    test("payment received and cancellation notify the shopper", async ({ client, assert }) => {
        mail.fake();
        const f = await fixture();
        await transition(client, f, "pending");
        await transition(client, f, "processing");
        /** A paid order is refunded, never cancelled: the cancellation is a second, unpaid order. */
        const unpaid = await fixture({ phone: f.phone });
        await transition(client, unpaid, "pending");
        await transition(client, unpaid, "cancelled");
        assert.lengthOf(await deliveries({ type: "order_paid" }), 2);
        assert.lengthOf(await deliveries({ type: "order_cancelled" }), 2);
        const texts = mockSmsGateway.list({ phone: f.phone }).map((m) => m.text);
        assert.isTrue(texts.some((t) => t.includes("پرداخت سفارش")));
        assert.isTrue(texts.some((t) => t.includes("لغو شد")));
    });

    test("mark shipped texts the tracking number and link", async ({ client, assert }) => {
        mail.fake();
        const f = await fixture();
        await transition(client, f, "pending");
        await transition(client, f, "processing");
        const res = await client
            .post(`/api/v1/admin/orders/${f.order.id}/mark-shipped`)
            .loginAs(f.admin)
            .json({ tracking_number: "IR998877", carrier: "پست", tracking_url: "https://tracking.post.ir/?id=IR998877" });
        res.assertStatus(200);

        const sms = mockSmsGateway.list({ phone: f.phone })[0];
        assert.include(sms.text, "IR998877");
        assert.include(sms.text, "https://tracking.post.ir/?id=IR998877");
        assert.lengthOf(await deliveries({ type: "order_shipped" }), 2);
    });

    test("notify_customer=false ships silently", async ({ client, assert }) => {
        const f = await fixture();
        await transition(client, f, "pending");
        await transition(client, f, "processing");
        await client
            .post(`/api/v1/admin/orders/${f.order.id}/mark-shipped`)
            .loginAs(f.admin)
            .json({ tracking_number: "X1", notify_customer: false });
        assert.lengthOf(await deliveries({ type: "order_shipped" }), 0);
    });

    test("refunds notify with the refunded amount, once per refund", async ({ assert }) => {
        const f = await fixture();
        const payload = {
            tenantId: TEST_TENANT_ID,
            orderId: Number(f.order.id),
            refundId: 77,
            amountMinor: 500_000,
            customerId: null,
        };
        await runInTestTenant(() => emitter.emit("order:refunded", payload));
        await runInTestTenant(() => emitter.emit("order:refunded", payload));
        const rows = await deliveries({ type: "order_refunded", channel: "sms" });
        assert.lengthOf(rows, 1, "the replayed event is deduplicated by idempotency key");
        assert.include(mockSmsGateway.list({ phone: f.phone })[0].text, "بازپرداخت");
    });

    test("per-channel toggles switch notifications off", async ({ client, assert }) => {
        mail.fake();
        await setTenantSetting("notifications", "order_placed_sms", false, "boolean");
        const f = await fixture();
        await transition(client, f, "pending");
        const rows = await deliveries({ type: "order_placed" });
        assert.deepEqual(
            rows.map((r) => r.channel),
            ["email"],
        );
        assert.lengthOf(mockSmsGateway.list({ phone: f.phone }), 0);
    });

    test("English-speaking shoppers get English copy", async ({ client, assert }) => {
        mail.fake();
        const f = await fixture({ locale: "en", phone: "09121110301" });
        await transition(client, f, "pending");
        assert.include(mockSmsGateway.list({ phone: f.phone })[0].text, `Order ${f.order.orderNumber} received`);
    });

    test("email is suppressed (not failed) when outbound mail is disabled", async ({ client, assert }) => {
        const f = await fixture();
        await transition(client, f, "pending");
        const [email] = await deliveries({ type: "order_placed", channel: "email" });
        assert.equal(email.status, "suppressed");
        assert.equal(email.error_code, "mail_disabled");
    });

    test("resend confirmation queues a fresh confirmation", async ({ client, assert }) => {
        mail.fake();
        const f = await fixture();
        await transition(client, f, "pending");
        const res = await client.post(`/api/v1/admin/orders/${f.order.id}/resend-confirmation`).loginAs(f.admin);
        res.assertStatus(202);
        assert.lengthOf(await deliveries({ type: "order_placed", channel: "sms" }), 2);
    });
});
