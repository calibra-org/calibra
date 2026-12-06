import mail from "@adonisjs/mail/services/main";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { UserFactory } from "#factories/user_factory";
import InventoryItem from "#models/inventory_item";
import ProductAlert from "#models/product_alert";
import InventoryService from "#services/inventory_service";
import { QUIET_HOURS_TIMEZONE } from "#services/messaging/quiet_hours";
import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import { evaluateProductAlerts, productAlertsConfig } from "#services/product_alerts";
import { createTaxableProduct, createVariation, resetWithFoundation } from "#tests/helpers/cart";
import {
    clearTenantSettings,
    deliveries,
    pinQuietHoursClockToNoon,
    resetMessaging,
    restoreMessagingDefaults,
    setQuietHoursClock,
} from "#tests/helpers/messaging";
import { createShopper } from "#tests/helpers/shopper";
import { runInTestTenant } from "#tests/helpers/tenant";

/** After-commit dispatch is fire-and-forget: poll until `check` holds (or give up and let the assertion fail). */
async function eventually<T>(read: () => Promise<T>, check: (value: T) => boolean, timeoutMs = 3000): Promise<T> {
    const until = Date.now() + timeoutMs;
    for (;;) {
        const value = await read();
        if (check(value) || Date.now() > until) return value;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
}

async function soldOutProduct(regularPrice = 1_000_000) {
    const product = await createTaxableProduct({ regularPrice, stockStatus: "outofstock" });
    await InventoryItem.query().where("product_id", Number(product.id)).update({ stock_quantity: 0 });
    return product;
}

test.group("Product alerts / subscribe + unsubscribe", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
        await resetMessaging();
    });

    test("a guest subscribes by email; subscribing again refreshes instead of duplicating", async ({ client, assert }) => {
        const product = await soldOutProduct();
        const body = { product_id: Number(product.id), type: "back_in_stock", channels: ["email"], email: "Guest@Example.com" };
        const created = await client.post("/api/v1/product-alerts").json(body);
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        assert.equal(created.body().data.status, "active");
        assert.deepEqual(created.body().data.channels, ["email"]);

        const again = await client.post("/api/v1/product-alerts").json({ ...body, email: "guest@example.com" });
        again.assertStatus(200);
        again.assertAgainstApiSpec();
        assert.equal(again.body().data.id, created.body().data.id);
        assert.equal(
            await ProductAlert.query()
                .count("* as c")
                .first()
                .then((r) => Number(r?.$extras.c)),
            1,
        );
    });

    test("guests cannot ask for SMS and in-stock products refuse back-in-stock alerts", async ({ client, assert }) => {
        const soldOut = await soldOutProduct();
        const sms = await client
            .post("/api/v1/product-alerts")
            .json({ product_id: Number(soldOut.id), type: "back_in_stock", channels: ["sms"] });
        sms.assertStatus(422);
        assert.equal(sms.body().errors[0].code, "E_ALERT_SIGN_IN_REQUIRED");

        const inStock = await createTaxableProduct({ regularPrice: 1_000_000 });
        const refused = await client
            .post("/api/v1/product-alerts")
            .json({ product_id: Number(inStock.id), type: "back_in_stock", channels: ["email"], email: "a@b.co" });
        refused.assertStatus(422);
        assert.equal(refused.body().errors[0].code, "E_ALERT_IN_STOCK");

        const noEmail = await client
            .post("/api/v1/product-alerts")
            .json({ product_id: Number(soldOut.id), type: "back_in_stock", channels: ["email"] });
        noEmail.assertStatus(422);
        assert.equal(noEmail.body().errors[0].code, "E_ALERT_EMAIL_REQUIRED");
    });

    test("variable products need the variant; price-drop targets must be below today's price", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000, type: "variable" });
        const variation = await createVariation(product, 1_200_000);
        const { user } = await createShopper();

        const noVariant = await client
            .post("/api/v1/product-alerts")
            .loginAs(user)
            .json({ product_id: Number(product.id), type: "price_drop", channels: ["sms"] });
        noVariant.assertStatus(422);
        assert.equal(noVariant.body().errors[0].code, "E_VARIATION_REQUIRED");

        const tooHigh = await client
            .post("/api/v1/product-alerts")
            .loginAs(user)
            .json({
                product_id: Number(product.id),
                variation_id: Number(variation.id),
                type: "price_drop",
                channels: ["sms"],
                target_price: 1_300_000,
            });
        tooHigh.assertStatus(422);
        assert.equal(tooHigh.body().errors[0].code, "E_ALERT_TARGET_NOT_LOWER");
        assert.equal(tooHigh.body().errors[0].current_price, 1_200_000);

        const ok = await client
            .post("/api/v1/product-alerts")
            .loginAs(user)
            .json({
                product_id: Number(product.id),
                variation_id: Number(variation.id),
                type: "price_drop",
                channels: ["sms", "email"],
                target_price: 1_000_000,
            });
        ok.assertStatus(201);
        ok.assertAgainstApiSpec();
        assert.equal(ok.body().data.baseline_price, 1_200_000);
        assert.equal(ok.body().data.target_price, 1_000_000);
    });

    test("the shopper lists and cancels their alerts; the token link unsubscribes", async ({ client, assert }) => {
        const product = await soldOutProduct();
        const { user } = await createShopper();
        const created = await client
            .post("/api/v1/product-alerts")
            .loginAs(user)
            .json({ product_id: Number(product.id), type: "back_in_stock", channels: ["sms"] });
        created.assertStatus(201);

        const listed = await client.get("/api/v1/account/product-alerts").loginAs(user);
        listed.assertStatus(200);
        listed.assertAgainstApiSpec();
        assert.lengthOf(listed.body().data, 1);
        assert.equal(listed.body().data[0].product.id, Number(product.id));
        (await client.get("/api/v1/account/product-alerts")).assertStatus(401);

        (await client.delete(`/api/v1/account/product-alerts/${created.body().data.id}`).loginAs(user)).assertStatus(204);
        const cancelled = await ProductAlert.findOrFail(created.body().data.id);
        assert.equal(cancelled.status, "cancelled");

        const guest = await client
            .post("/api/v1/product-alerts")
            .json({ product_id: Number(product.id), type: "back_in_stock", channels: ["email"], email: "g@example.com" });
        const alert = await ProductAlert.findOrFail(guest.body().data.id);
        const unsubscribed = await client.post("/api/v1/product-alerts/unsubscribe").json({ token: alert.token });
        unsubscribed.assertStatus(200);
        unsubscribed.assertAgainstApiSpec();
        assert.equal(unsubscribed.body().data.status, "cancelled");
        (await client.post("/api/v1/product-alerts/unsubscribe").json({ token: "0".repeat(40) })).assertStatus(404);
    });
});

test.group("Product alerts / triggers", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
        await resetMessaging();
        await clearTenantSettings("notifications");
        productAlertsConfig.batchSize = 200;
    });
    group.each.teardown(() => {
        mail.restore();
        pinQuietHoursClockToNoon();
    });
    group.teardown(() => restoreMessagingDefaults());

    test("admin restock texts + emails the waiting shopper exactly once", async ({ client, assert }) => {
        const { mails } = mail.fake();
        const product = await soldOutProduct();
        const admin = await UserFactory.apply("owner").create();
        const { user, phone } = await createShopper({ email: "sara@example.com" });
        await client
            .post("/api/v1/product-alerts")
            .loginAs(user)
            .json({ product_id: Number(product.id), type: "back_in_stock", channels: ["sms", "email"] });

        const restock = await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, stock_quantity: 5 }] });
        restock.assertStatus(200);
        restock.assertAgainstApiSpec();
        assert.equal(restock.body().data[0].stock_status, "instock");

        const rows = await eventually(
            () => deliveries({ type: "product_back_in_stock" }),
            (list) => list.length === 2 && list.every((row) => row.status === "sent"),
        );
        assert.sameMembers(
            rows.map((row) => `${row.channel}:${row.status}`),
            ["sms:sent", "email:sent"],
        );
        const sms = mockSmsGateway.list({ phone })[0];
        assert.include(sms.text, "موجود شد");
        assert.include(sms.text, "/alerts/unsubscribe?token=");
        assert.isTrue(mails.sent().length >= 1);

        const alert = await ProductAlert.query().firstOrFail();
        assert.equal(alert.status, "fulfilled");

        /** Sold out and back again: the fulfilled alert never fires twice. */
        await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, stock_quantity: 0 }] });
        await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, stock_quantity: 9 }] });
        await runInTestTenant(() => evaluateProductAlerts([Number(product.id)]));
        assert.lengthOf(await deliveries({ type: "product_back_in_stock" }), 2);
        assert.lengthOf(mockSmsGateway.list({ phone }), 1);
    });

    test("an order cancellation restock (ledger increment) wakes the alert too", async ({ client, assert }) => {
        const product = await soldOutProduct();
        const { user, phone } = await createShopper();
        await client
            .post("/api/v1/product-alerts")
            .loginAs(user)
            .json({ product_id: Number(product.id), type: "back_in_stock", channels: ["sms"] });

        await runInTestTenant(() => new InventoryService().increment({ productId: product.id }, 2, { kind: "order", id: 1 }));
        const rows = await eventually(
            () => deliveries({ type: "product_back_in_stock", channel: "sms" }),
            (list) => list.length === 1 && list[0].status === "sent",
        );
        assert.lengthOf(rows, 1);
        assert.lengthOf(mockSmsGateway.list({ phone }), 1);
    });

    test("a variant alert only fires for its own variant", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000, type: "variable" });
        const red = await createVariation(product, 1_000_000);
        const blue = await createVariation(product, 1_000_000);
        await InventoryItem.query()
            .whereIn("variation_id", [Number(red.id), Number(blue.id)])
            .update({ stock_quantity: 0, stock_status: "outofstock" });
        const admin = await UserFactory.apply("owner").create();
        const { user } = await createShopper();
        await client
            .post("/api/v1/product-alerts")
            .loginAs(user)
            .json({ product_id: Number(product.id), variation_id: Number(red.id), type: "back_in_stock", channels: ["sms"] });

        await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: Number(blue.id), stock_quantity: 3 }] });
        await runInTestTenant(() => evaluateProductAlerts([Number(product.id)]));
        assert.lengthOf(await deliveries({ type: "product_back_in_stock" }), 0);

        await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: Number(red.id), stock_quantity: 3 }] });
        const rows = await eventually(
            () => deliveries({ type: "product_back_in_stock" }),
            (list) => list.length === 1,
        );
        assert.lengthOf(rows, 1);
    });

    test("a price drop below the target fires; a smaller drop does not", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const admin = await UserFactory.apply("owner").create();
        const { user: targeted, phone: targetedPhone } = await createShopper();
        const { user: anyDrop, phone: anyDropPhone } = await createShopper();
        await client
            .post("/api/v1/product-alerts")
            .loginAs(targeted)
            .json({ product_id: Number(product.id), type: "price_drop", channels: ["sms"], target_price: 700_000 });
        await client
            .post("/api/v1/product-alerts")
            .loginAs(anyDrop)
            .json({ product_id: Number(product.id), type: "price_drop", channels: ["sms"] });

        (await client.patch(`/api/v1/admin/products/${product.id}`).loginAs(admin).json({ sale_price: 900_000 })).assertStatus(
            200,
        );
        await eventually(
            () => Promise.resolve(mockSmsGateway.list({ phone: anyDropPhone })),
            (list) => list.length === 1,
        );
        assert.lengthOf(mockSmsGateway.list({ phone: anyDropPhone }), 1);
        assert.include(mockSmsGateway.list({ phone: anyDropPhone })[0].text, "کاهش یافت");
        assert.lengthOf(mockSmsGateway.list({ phone: targetedPhone }), 0);

        (await client.patch(`/api/v1/admin/products/${product.id}`).loginAs(admin).json({ sale_price: 650_000 })).assertStatus(
            200,
        );
        await eventually(
            () => Promise.resolve(mockSmsGateway.list({ phone: targetedPhone })),
            (list) => list.length === 1,
        );
        assert.lengthOf(mockSmsGateway.list({ phone: targetedPhone }), 1);
        assert.lengthOf(mockSmsGateway.list({ phone: anyDropPhone }), 1, "already fulfilled — no second text");
    });

    test("quiet hours hold the SMS until morning while email goes out at once", async ({ client, assert }) => {
        mail.fake();
        setQuietHoursClock(
            DateTime.now()
                .setZone(QUIET_HOURS_TIMEZONE)
                .plus({ days: 1 })
                .set({ hour: 23, minute: 30, second: 0, millisecond: 0 }),
        );
        const product = await soldOutProduct();
        const admin = await UserFactory.apply("owner").create();
        const { user, phone } = await createShopper({ email: "night@example.com" });
        await client
            .post("/api/v1/product-alerts")
            .loginAs(user)
            .json({ product_id: Number(product.id), type: "back_in_stock", channels: ["sms", "email"] });
        await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, stock_quantity: 4 }] });

        const rows = await eventually(
            () => deliveries({ type: "product_back_in_stock" }),
            (list) => list.length === 2 && list.some((row) => row.channel === "email" && row.status === "sent"),
        );
        const sms = rows.find((row) => row.channel === "sms")!;
        const email = rows.find((row) => row.channel === "email")!;
        assert.equal(sms.status, "queued");
        assert.isNotNull(sms.scheduled_for);
        assert.equal(email.status, "sent");
        assert.lengthOf(mockSmsGateway.list({ phone }), 0);
    });

    test("a large fan-out is fulfilled across batches, each shopper once", async ({ client, assert }) => {
        productAlertsConfig.batchSize = 2;
        const product = await soldOutProduct();
        const admin = await UserFactory.apply("owner").create();
        for (let i = 0; i < 5; i++) {
            const { user } = await createShopper();
            await client
                .post("/api/v1/product-alerts")
                .loginAs(user)
                .json({ product_id: Number(product.id), type: "back_in_stock", channels: ["sms"] });
        }
        await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, stock_quantity: 50 }] });
        const rows = await eventually(
            () => deliveries({ type: "product_back_in_stock" }),
            (list) => list.length === 5,
        );
        assert.lengthOf(rows, 5);
        assert.equal(
            await ProductAlert.query()
                .where("status", "fulfilled")
                .count("* as c")
                .first()
                .then((r) => Number(r?.$extras.c)),
            5,
        );
    });

    test("toggling the template off in Settings suppresses that channel", async ({ client, assert }) => {
        const { setTenantSetting } = await import("#tests/helpers/messaging");
        await setTenantSetting("notifications", "product_back_in_stock_sms", false, "boolean");
        const product = await soldOutProduct();
        const admin = await UserFactory.apply("owner").create();
        const { user, phone } = await createShopper();
        await client
            .post("/api/v1/product-alerts")
            .loginAs(user)
            .json({ product_id: Number(product.id), type: "back_in_stock", channels: ["sms"] });
        await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: null, stock_quantity: 4 }] });
        await eventually(
            () => ProductAlert.query().where("status", "fulfilled").first(),
            (row) => row !== null,
        );
        assert.lengthOf(mockSmsGateway.list({ phone }), 0);
        assert.lengthOf(await deliveries({ type: "product_back_in_stock" }), 0);
    });
});

test.group("Admin / product stock + alerts", (group) => {
    group.each.setup(async () => {
        await resetWithFoundation();
        await resetMessaging();
    });

    test("inventory + alerts endpoints are admin-only", async ({ client }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const { user } = await createShopper();
        (await client.get(`/api/v1/admin/products/${product.id}/inventory`)).assertStatus(401);
        (await client.get(`/api/v1/admin/products/${product.id}/alerts`)).assertStatus(401);
        (await client.get(`/api/v1/admin/products/${product.id}/alerts`).loginAs(user)).assertStatus(401);
        (await client.patch(`/api/v1/admin/products/${product.id}/inventory`).loginAs(user).json({ items: [] })).assertStatus(
            401,
        );
    });

    test("lists inventory rows, validates variations, and audits the change", async ({ client, assert }) => {
        const product = await createTaxableProduct({ regularPrice: 1_000_000, type: "variable" });
        const variation = await createVariation(product, 1_000_000);
        const other = await createTaxableProduct({ regularPrice: 1_000_000, type: "variable" });
        const foreign = await createVariation(other, 1_000_000);
        const admin = await UserFactory.apply("owner").create();

        const listed = await client.get(`/api/v1/admin/products/${product.id}/inventory`).loginAs(admin);
        listed.assertStatus(200);
        listed.assertAgainstApiSpec();
        assert.lengthOf(listed.body().data, 2);

        const mismatch = await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: Number(foreign.id), stock_quantity: 1 }] });
        mismatch.assertStatus(422);
        assert.equal(mismatch.body().errors[0].code, "E_VARIATION_MISMATCH");

        const updated = await client
            .patch(`/api/v1/admin/products/${product.id}/inventory`)
            .loginAs(admin)
            .json({ items: [{ variation_id: Number(variation.id), stock_quantity: 7 }] });
        updated.assertStatus(200);
        const row = updated.body().data.find((r: { variation_id: number | null }) => r.variation_id === Number(variation.id));
        assert.equal(row.stock_quantity, 7);
    });

    test("alerts list shows masked recipients and waiting counts", async ({ client, assert }) => {
        const product = await soldOutProduct();
        const admin = await UserFactory.apply("owner").create();
        const { user } = await createShopper();
        await client
            .post("/api/v1/product-alerts")
            .loginAs(user)
            .json({ product_id: Number(product.id), type: "back_in_stock", channels: ["sms"] });
        await client
            .post("/api/v1/product-alerts")
            .json({ product_id: Number(product.id), type: "price_drop", channels: ["email"], email: "watch@example.com" });

        const response = await client.get(`/api/v1/admin/products/${product.id}/alerts`).loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepEqual(response.body().summary, { back_in_stock_waiting: 1, price_drop_waiting: 1, notified: 0 });
        assert.lengthOf(response.body().data, 2);
        for (const row of response.body().data) assert.include(row.recipient, "*");

        const filtered = await client
            .get(`/api/v1/admin/products/${product.id}/alerts`)
            .qs({ "filter[]": "type:eq:price_drop" })
            .loginAs(admin);
        filtered.assertStatus(200);
        assert.lengthOf(filtered.body().data, 1);
    });
});
