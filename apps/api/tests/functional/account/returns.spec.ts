import mail from "@adonisjs/mail/services/main";
import { test } from "@japa/runner";
import sharp from "sharp";

import { OrderStatus } from "#enums/order_status";
import AdminNotification from "#models/admin_notification";
import InventoryItem from "#models/inventory_item";
import OrderLineItem from "#models/order_line_item";
import OrderRefund from "#models/order_refund";
import ReturnRequest from "#models/return_request";
import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import SettingsService from "#services/settings_service";
import { createAdmin, createShopper, orderFor, resetAccountArea } from "#tests/helpers/account";
import { clearTenantSettings, deliveries, resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

/** Write a `returns.*` setting through the service so the cached group is invalidated. */
async function shopSetting(key: string, value: unknown, type: "number" | "boolean") {
    await runInTestTenant(() => new SettingsService().set("returns", key, value, type));
}

async function lineOf(orderId: number | bigint) {
    return OrderLineItem.query().where("order_id", Number(orderId)).firstOrFail();
}

test.group("Account / returns — request", (group) => {
    group.each.setup(async () => {
        await resetAccountArea();
        await resetMessaging();
        await clearTenantSettings("returns");
        await clearTenantSettings("notifications");
    });
    group.each.teardown(() => mail.restore());
    group.teardown(() => restoreMessagingDefaults());

    test("a delivered order inside the window can be returned; admins + shopper are notified", async ({ client, assert }) => {
        mail.fake();
        const admin = await createAdmin();
        const { user, customer, phone } = await createShopper();
        const order = await orderFor(customer, { quantity: 3, deliveredDaysAgo: 2 });
        const line = await lineOf(order.id);

        const response = await client
            .post(`/api/v1/account/orders/${order.id}/returns`)
            .loginAs(user)
            .json({
                items: [{ order_line_item_id: Number(line.id), quantity: 2 }],
                reason: "damaged",
                description: "Box was crushed",
            });
        response.assertStatus(201);
        response.assertAgainstApiSpec();
        const data = response.body().data;
        assert.equal(data.status, "requested");
        assert.equal(data.return_number, 1000);
        assert.equal(data.item_count, 2);
        assert.equal(data.items[0].refund_estimate, 2_000_000);

        const bell = await AdminNotification.query().where("user_id", Number(admin.id)).where("type", "return.requested");
        assert.lengthOf(bell, 1);
        const rows = await deliveries({ type: "return_requested" });
        assert.sameMembers(
            rows.map((r) => r.channel),
            ["sms"],
        );
        assert.include(mockSmsGateway.list({ phone })[0].text, "مرجوعی 1000");

        /** Only one unit is left to return now. */
        const detail = await client.get(`/api/v1/account/orders/${order.id}`).loginAs(user);
        assert.equal(detail.body().data.return_eligibility.lines[0].returnable_quantity, 1);
        assert.lengthOf(detail.body().data.returns, 1);
    });

    test("more units than are returnable is refused", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const order = await orderFor(customer, { quantity: 2 });
        const line = await lineOf(order.id);
        const response = await client
            .post(`/api/v1/account/orders/${order.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(line.id), quantity: 3 }], reason: "other" });
        response.assertStatus(422);
        assert.equal(response.body().errors[0].code, "E_RETURN_QUANTITY_EXCEEDS");

        /** Two requests of 1 unit each exhaust a 2-unit line; a third is "nothing left". */
        for (let i = 0; i < 2; i += 1) {
            const ok = await client
                .post(`/api/v1/account/orders/${order.id}/returns`)
                .loginAs(user)
                .json({ items: [{ order_line_item_id: Number(line.id), quantity: 1 }], reason: "other" });
            ok.assertStatus(201);
        }
        const none = await client
            .post(`/api/v1/account/orders/${order.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(line.id), quantity: 1 }], reason: "other" });
        none.assertStatus(422);
        assert.equal(none.body().errors[0].code, "E_RETURN_NOTHING_LEFT");
    });

    test("outside the window, undelivered, or with returns disabled the request is refused", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const late = await orderFor(customer, { deliveredDaysAgo: 8 });
        const lateLine = await lineOf(late.id);
        const expired = await client
            .post(`/api/v1/account/orders/${late.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(lateLine.id), quantity: 1 }], reason: "other" });
        expired.assertStatus(422);
        assert.equal(expired.body().errors[0].code, "E_RETURN_WINDOW_EXPIRED");

        /** A longer shop window lets the same order through. */
        await shopSetting("window_days", 14, "number");
        const allowed = await client
            .post(`/api/v1/account/orders/${late.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(lateLine.id), quantity: 1 }], reason: "other" });
        allowed.assertStatus(201);

        const processing = await orderFor(customer, { status: OrderStatus.Processing });
        const processingLine = await lineOf(processing.id);
        const undelivered = await client
            .post(`/api/v1/account/orders/${processing.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(processingLine.id), quantity: 1 }], reason: "other" });
        undelivered.assertStatus(422);
        assert.equal(undelivered.body().errors[0].code, "E_RETURN_NOT_DELIVERED");

        await shopSetting("enabled", false, "boolean");
        const fresh = await orderFor(customer);
        const freshLine = await lineOf(fresh.id);
        const disabled = await client
            .post(`/api/v1/account/orders/${fresh.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(freshLine.id), quantity: 1 }], reason: "other" });
        disabled.assertStatus(422);
        assert.equal(disabled.body().errors[0].code, "E_RETURNS_DISABLED");
    });

    test("a line from another order and another shopper's order are refused", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const order = await orderFor(customer);
        const otherOrder = await orderFor(customer);
        const foreignLine = await lineOf(otherOrder.id);
        const wrongLine = await client
            .post(`/api/v1/account/orders/${order.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(foreignLine.id), quantity: 1 }], reason: "other" });
        wrongLine.assertStatus(422);
        assert.equal(wrongLine.body().errors[0].code, "E_RETURN_LINE_INVALID");

        const stranger = await createShopper();
        const strangers = await orderFor(stranger.customer);
        const strangerLine = await lineOf(strangers.id);
        const forbidden = await client
            .post(`/api/v1/account/orders/${strangers.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(strangerLine.id), quantity: 1 }], reason: "other" });
        forbidden.assertStatus(403);
    });

    test("validation errors are localized", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const order = await orderFor(customer);
        const response = await client
            .post(`/api/v1/account/orders/${order.id}/returns`)
            .loginAs(user)
            .header("Accept-Language", "fa")
            .json({ items: [], reason: "nope" });
        response.assertStatus(422);
        const fields = (response.body().errors as Array<{ field: string; message: string }>).map((e) => e.field);
        assert.includeMembers(fields, ["items", "reason"]);
        assert.isTrue((response.body().errors as Array<{ message: string }>).every((e) => /[؀-ۿ]/.test(e.message)));
    });

    test("photos: upload re-encodes to WebP under the shopper's prefix; foreign keys are refused", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#ff0000" } })
            .png()
            .toBuffer();
        const upload = await client
            .post("/api/v1/account/returns/photos")
            .loginAs(user)
            .file("photo", png, { filename: "box.png" });
        upload.assertStatus(201);
        upload.assertAgainstApiSpec();
        const key = upload.body().data.key as string;
        assert.match(key, new RegExp(`^tenants/${TEST_TENANT_ID}/returns/c${customer.id}/[a-f0-9]{32}\\.webp$`));

        const notImage = await client
            .post("/api/v1/account/returns/photos")
            .loginAs(user)
            .file("photo", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), { filename: "x.svg" });
        notImage.assertStatus(422);

        const order = await orderFor(customer);
        const line = await lineOf(order.id);
        const ok = await client
            .post(`/api/v1/account/orders/${order.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(line.id), quantity: 1 }], reason: "damaged", photos: [key] });
        ok.assertStatus(201);
        assert.lengthOf(ok.body().data.photos, 1);
        assert.isTrue((ok.body().data.photos[0] as string).endsWith(key));

        const foreign = `tenants/${TEST_TENANT_ID}/returns/c999999/${"a".repeat(32)}.webp`;
        const refused = await client
            .post(`/api/v1/account/orders/${order.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(line.id), quantity: 1 }], reason: "damaged", photos: [foreign] });
        refused.assertStatus(422);
        assert.equal(refused.body().errors[0].code, "E_RETURN_PHOTO_INVALID");
    });

    test("list + detail are scoped to the shopper; a pending request can be withdrawn", async ({ client, assert }) => {
        const { user, customer } = await createShopper();
        const order = await orderFor(customer);
        const line = await lineOf(order.id);
        const created = await client
            .post(`/api/v1/account/orders/${order.id}/returns`)
            .loginAs(user)
            .json({ items: [{ order_line_item_id: Number(line.id), quantity: 1 }], reason: "changed_mind" });
        const id = created.body().data.id;

        const list = await client.get("/api/v1/account/returns").loginAs(user);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.lengthOf(list.body().data, 1);

        const stranger = await createShopper();
        (await client.get(`/api/v1/account/returns/${id}`).loginAs(stranger.user)).assertStatus(404);
        const strangerList = await client.get("/api/v1/account/returns").loginAs(stranger.user);
        assert.lengthOf(strangerList.body().data, 0);

        const show = await client.get(`/api/v1/account/returns/${id}`).loginAs(user);
        show.assertStatus(200);
        show.assertAgainstApiSpec();

        const cancel = await client.post(`/api/v1/account/returns/${id}/cancel`).loginAs(user);
        cancel.assertStatus(200);
        assert.equal(cancel.body().data.status, "cancelled");
        const again = await client.post(`/api/v1/account/returns/${id}/cancel`).loginAs(user);
        again.assertStatus(422);
        assert.equal(again.body().errors[0].code, "E_RETURN_ILLEGAL_TRANSITION");

        /** A withdrawn request frees its units again. */
        const detail = await client.get(`/api/v1/account/orders/${order.id}`).loginAs(user);
        assert.equal(detail.body().data.return_eligibility.lines[0].returnable_quantity, 2);
    });
});

test.group("Admin / returns — lifecycle", (group) => {
    group.each.setup(async () => {
        await resetAccountArea();
        await resetMessaging();
        await clearTenantSettings("returns");
        await clearTenantSettings("notifications");
    });
    group.each.teardown(() => mail.restore());
    group.teardown(() => restoreMessagingDefaults());

    async function requested(quantity = 2) {
        const admin = await createAdmin();
        const shopper = await createShopper({ email: "sara@example.com" });
        const order = await orderFor(shopper.customer, { quantity: 2 });
        const line = await lineOf(order.id);
        const { returnService } = await import("#services/return_service");
        const { runInTestTenant } = await import("#tests/helpers/tenant");
        const row = await runInTestTenant(() =>
            returnService.create(order, shopper.customer, {
                items: [{ orderLineItemId: Number(line.id), quantity }],
                reason: "damaged",
            }),
        );
        return { admin, shopper, order, line, row };
    }

    test("approve → receive → refund issues a line refund, restocks, and notifies the shopper", async ({ client, assert }) => {
        mail.fake();
        const { admin, shopper, order, line, row } = await requested(1);
        const stockBefore = await InventoryItem.query().where("product_id", Number(line.productId)).firstOrFail();

        const approve = await client
            .post(`/api/v1/admin/returns/${row.id}/approve`)
            .loginAs(admin)
            .json({ note: "Send it to the warehouse" });
        approve.assertStatus(200);
        approve.assertAgainstApiSpec();
        assert.equal(approve.body().data.status, "approved");
        assert.equal(approve.body().data.admin_note, "Send it to the warehouse");
        assert.equal(approve.body().data.decided_by.id, Number(admin.id));
        assert.isTrue(mockSmsGateway.list({ phone: shopper.phone }).some((m) => m.text.includes("تأیید شد")));

        const refundEarly = await client.post(`/api/v1/admin/returns/${row.id}/refund`).loginAs(admin).json({});
        refundEarly.assertStatus(422);
        assert.equal(refundEarly.body().errors[0].code, "E_RETURN_ILLEGAL_TRANSITION");

        const receive = await client.post(`/api/v1/admin/returns/${row.id}/receive`).loginAs(admin).json({});
        receive.assertStatus(200);
        assert.equal(receive.body().data.status, "received");

        const refund = await client.post(`/api/v1/admin/returns/${row.id}/refund`).loginAs(admin).json({ restock: true });
        refund.assertStatus(200);
        refund.assertAgainstApiSpec();
        const data = refund.body().data;
        assert.equal(data.status, "refunded");
        assert.equal(data.refund_amount, 1_000_000);
        assert.isNumber(data.refund_id);

        const refunds = await OrderRefund.query().where("order_id", Number(order.id)).preload("lineItems");
        assert.lengthOf(refunds, 1);
        assert.equal(Number(refunds[0].amountMinor), 1_000_000);
        assert.equal(refunds[0].lineItems[0].quantity, 1);
        assert.equal(refunds[0].idempotencyKey, `return-${row.id}`);

        const stockAfter = await InventoryItem.query().where("product_id", Number(line.productId)).firstOrFail();
        assert.equal(Number(stockAfter.stockQuantity), Number(stockBefore.stockQuantity) + 1);

        assert.isAbove((await deliveries({ type: "order_refunded" })).length, 0);
        await order.refresh();
        /** Half the order refunded → still completed, but it now sits in the "returned" tab. */
        assert.equal(order.status, OrderStatus.Completed);
        const counts = await client.get("/api/v1/account/orders/counts").loginAs(shopper.user);
        assert.equal(counts.body().data.returned, 1);
    });

    test("the admin detail names the reviewer (never by email) and carries the order's total and status", async ({
        client,
        assert,
    }) => {
        const { admin, order, row } = await requested(1);
        await client.post(`/api/v1/admin/returns/${row.id}/approve`).loginAs(admin).json({});

        const show = await client.get(`/api/v1/admin/returns/${row.id}`).loginAs(admin);
        show.assertStatus(200);
        show.assertAgainstApiSpec();
        const data = show.body().data;
        await order.refresh();
        assert.equal(data.order_total_minor, Number(order.grandTotal));
        assert.equal(data.order_status, order.status);
        assert.isNull(data.items[0].variant_label);
        assert.equal(data.decided_by.id, Number(admin.id));
        if (admin.displayName) assert.equal(data.decided_by.name, admin.displayName);
        else assert.isNull(data.decided_by.name);
        assert.notInclude(String(data.decided_by.name ?? ""), "@");
    });

    test("refunding every unit moves the order to refunded", async ({ client, assert }) => {
        mail.fake();
        const { admin, order, row } = await requested(2);
        await client.post(`/api/v1/admin/returns/${row.id}/approve`).loginAs(admin).json({});
        await client.post(`/api/v1/admin/returns/${row.id}/receive`).loginAs(admin).json({});
        const refund = await client.post(`/api/v1/admin/returns/${row.id}/refund`).loginAs(admin).json({ restock: false });
        refund.assertStatus(200);
        await order.refresh();
        assert.equal(order.status, OrderStatus.Refunded);
    });

    test("reject requires a note, tells the shopper why, and frees the units", async ({ client, assert }) => {
        mail.fake();
        const { admin, shopper, order, row } = await requested(2);
        const missing = await client.post(`/api/v1/admin/returns/${row.id}/reject`).loginAs(admin).json({});
        missing.assertStatus(422);

        const reject = await client.post(`/api/v1/admin/returns/${row.id}/reject`).loginAs(admin).json({ note: "Used item" });
        reject.assertStatus(200);
        assert.equal(reject.body().data.status, "rejected");
        const rejected = await deliveries({ type: "return_rejected" });
        assert.sameMembers(
            rejected.map((r) => r.channel),
            ["sms", "email"],
        );
        assert.isTrue(mockSmsGateway.list({ phone: shopper.phone }).some((m) => m.text.includes("پذیرفته نشد")));

        const approveAfter = await client.post(`/api/v1/admin/returns/${row.id}/approve`).loginAs(admin).json({});
        approveAfter.assertStatus(422);

        const detail = await client.get(`/api/v1/account/orders/${order.id}`).loginAs(shopper.user);
        assert.equal(detail.body().data.return_eligibility.lines[0].returnable_quantity, 2);
    });

    test("approval SMS during quiet hours is held, email is not", async ({ client, assert }) => {
        mail.fake();
        const { DateTime } = await import("luxon");
        const { setQuietHoursClock, pinQuietHoursClockToNoon } = await import("#tests/helpers/messaging");
        const { admin, row } = await requested(1);
        /** Tomorrow 23:30 Tehran: quiet, and its morning release is still in the real future, so the dispatcher holds it. */
        const quietNight = DateTime.now()
            .setZone("Asia/Tehran")
            .plus({ days: 1 })
            .set({ hour: 23, minute: 30, second: 0, millisecond: 0 });
        setQuietHoursClock(quietNight.toUTC());
        await client.post(`/api/v1/admin/returns/${row.id}/approve`).loginAs(admin).json({});
        const rows = await deliveries({ type: "return_approved" });
        const sms = rows.find((r) => r.channel === "sms")!;
        const email = rows.find((r) => r.channel === "email")!;
        assert.isNotNull(sms.scheduled_for);
        assert.equal(sms.status, "queued");
        assert.isNull(email.scheduled_for);
        pinQuietHoursClockToNoon();
    });

    test("list with status tabs + counts, detail, and non-admins are refused", async ({ client, assert }) => {
        const { admin, shopper, row } = await requested(1);
        const list = await client.get("/api/v1/admin/returns?tab=requested").loginAs(admin);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.lengthOf(list.body().data, 1);
        assert.equal(list.body().data[0].customer.name, "Sara Karimi");

        const empty = await client.get("/api/v1/admin/returns?tab=approved").loginAs(admin);
        assert.lengthOf(empty.body().data, 0);

        const search = await client.get(`/api/v1/admin/returns?q=${row.returnNumber}`).loginAs(admin);
        assert.lengthOf(search.body().data, 1);

        const counts = await client.get("/api/v1/admin/returns/counts").loginAs(admin);
        counts.assertStatus(200);
        counts.assertAgainstApiSpec();
        assert.equal(counts.body().data.all, 1);
        assert.equal(counts.body().data.requested, 1);

        const show = await client.get(`/api/v1/admin/returns/${row.id}`).loginAs(admin);
        show.assertStatus(200);
        show.assertAgainstApiSpec();

        (await client.get("/api/v1/admin/returns").loginAs(shopper.user)).assertStatus(403);
        (await client.get("/api/v1/admin/returns")).assertStatus(401);
        (await client.post(`/api/v1/admin/returns/${row.id}/approve`).loginAs(shopper.user).json({})).assertStatus(403);
        const missing = await ReturnRequest.query().max("id as max").first();
        (await client.get(`/api/v1/admin/returns/${Number(missing?.$extras.max ?? 0) + 99}`).loginAs(admin)).assertStatus(404);
    });
});
