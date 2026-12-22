import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import { UserFactory } from "#factories/user_factory";
import AdminNotification from "#models/admin_notification";
import InventoryItem from "#models/inventory_item";
import OrderAddress from "#models/order_address";
import ProductReview from "#models/product_review";
import { orderStateMachine } from "#services/order_state_machine";
import { createTaxableProduct } from "#tests/helpers/cart";
import { iranRegionId, makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const URL = "/api/v1/admin/notifications";

async function addBillingAddress(
    orderId: bigint | number,
    who: { firstName: string; lastName: string; phone: string | null },
): Promise<void> {
    await OrderAddress.create({
        orderId,
        kind: "billing",
        ...who,
        addressLine1: "Test St 1",
        city: "Tehran",
        country: "IR",
        regionId: await iranRegionId(),
        postcode: "1234567890",
        attributes: {},
    } as never);
}

async function seedNotification(userId: bigint | number, overrides: Partial<AdminNotification> = {}) {
    return AdminNotification.create({
        tenantId: TEST_TENANT_ID,
        userId,
        type: "order.placed",
        titleKey: "notifications.order_placed.title",
        bodyKey: "notifications.order_placed.body",
        params: { number: "1042", customer: "sara@example.com" },
        entityKind: "order",
        entityId: 42,
        ...overrides,
    });
}

test.group("/api/v1/admin/notifications", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await AdminNotification.query().delete();
    });

    test("requires authentication", async ({ client }) => {
        const res = await client.get(URL);
        res.assertStatus(401);
    });

    test("is forbidden for non-admins", async ({ client }) => {
        const shopper = await UserFactory.create();
        const res = await client.get(URL).loginAs(shopper);
        res.assertStatus(401);
    });

    test("lists only the caller's notifications, newest first, with an unread count", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const other = await UserFactory.apply("owner").create();
        await seedNotification(admin.id, { createdAt: DateTime.utc().minus({ hours: 1 }) } as never);
        await seedNotification(admin.id, { readAt: DateTime.utc(), params: { number: "1043", customer: "x" } } as never);
        await seedNotification(other.id);

        const res = await client.get(URL).header("accept-language", "en").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body();
        assert.lengthOf(body.data, 2);
        assert.equal(body.meta.unread, 1);
        assert.equal(body.meta.channel, `notifications/${TEST_TENANT_ID}/${admin.id}`);
        assert.equal(body.data[0].title, "New order #1043");
        assert.equal(body.data[1].body, "Placed by \u2068sa**@example.com\u2069.");
    });

    test("an order notification with no customer label reads Guest in both locales", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        await seedNotification(admin.id, { params: { number: "1050", customer: "" }, entityId: 999_999 } as never);
        const en = await client.get(URL).header("accept-language", "en").loginAs(admin);
        en.assertStatus(200);
        en.assertAgainstApiSpec();
        assert.equal(en.body().data[0].body, "Placed by a guest.");
        const fa = await client.get(URL).header("accept-language", "fa").loginAs(admin);
        assert.equal(fa.body().data[0].body, "ثبت‌شده توسط مهمان.");
    });

    test("an older blank-label order notification is filled from the order at read time", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const named = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        await addBillingAddress(named.id, { firstName: "Shohreh", lastName: "Mohaddesi", phone: "+989137305871" });
        const phoneOnly = await makeDraftOrder({
            customerId: null,
            productId: Number(product.id),
            quantity: 1,
            price: 1_000_000,
        });
        await addBillingAddress(phoneOnly.id, { firstName: "", lastName: "", phone: "+989137305871" });
        await seedNotification(admin.id, {
            params: { number: "1", customer: "" },
            entityId: Number(named.id),
            createdAt: DateTime.utc().minus({ hours: 1 }),
        } as never);
        await seedNotification(admin.id, { params: { number: "2", customer: "" }, entityId: Number(phoneOnly.id) } as never);

        const res = await client.get(URL).header("accept-language", "en").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data[0].body, "Placed by \u20680913****871\u2069.");
        assert.equal(res.body().data[1].body, "Placed by \u2068Shohreh Mohaddesi\u2069.");
        const stored = await AdminNotification.query().where("user_id", Number(admin.id)).orderBy("id", "asc");
        assert.equal(stored[0]?.params.customer, "", "the read-time fill is never persisted");
    });

    test("filters to unread with the TableView grammar and renders Persian copy", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        await seedNotification(admin.id);
        await seedNotification(admin.id, { readAt: DateTime.utc() } as never);
        const res = await client.get(URL).qs({ "filter[]": "read_at:isnull" }).header("accept-language", "fa").loginAs(admin);
        res.assertStatus(200);
        assert.lengthOf(res.body().data, 1);
        assert.equal(res.body().data[0].title, "سفارش جدید #1042");
    });

    test("marks one read idempotently and 404s for another admin's notification", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const other = await UserFactory.apply("owner").create();
        const mine = await seedNotification(admin.id);
        const theirs = await seedNotification(other.id);

        const first = await client.post(`${URL}/${mine.id}/read`).loginAs(admin);
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        const readAt = first.body().data.read_at;
        assert.isString(readAt);
        const second = await client.post(`${URL}/${mine.id}/read`).loginAs(admin);
        assert.equal(second.body().data.read_at, readAt);

        const forbidden = await client.post(`${URL}/${theirs.id}/read`).loginAs(admin);
        forbidden.assertStatus(404);
    });

    test("marks all read and reports the unread count", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        await seedNotification(admin.id);
        await seedNotification(admin.id);
        const res = await client.post(`${URL}/read-all`).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.updated, 2);
        const count = await client.get(`${URL}/unread-count`).loginAs(admin);
        count.assertStatus(200);
        count.assertAgainstApiSpec();
        assert.equal(count.body().data.unread, 0);
    });

    test("counts per read state under the type filter, only the caller's", async ({ client, assert }) => {
        const admin = await UserFactory.apply("staff").create();
        const other = await UserFactory.apply("owner").create();
        await seedNotification(admin.id);
        await seedNotification(admin.id, { readAt: DateTime.utc() });
        await seedNotification(admin.id, {
            type: "product.low_stock",
            titleKey: "notifications.low_stock.title",
            entityKind: "product",
        });
        await seedNotification(other.id);

        const all = await client.get(`${URL}/counts`).loginAs(admin);
        all.assertStatus(200);
        all.assertAgainstApiSpec();
        assert.deepEqual(all.body().data, { all: 3, unread: 2, read: 1 });

        const orders = await client
            .get(`${URL}/counts`)
            .qs({ "filter[]": ["type:in:order.placed", "read_at:isnull"] })
            .loginAs(admin);
        orders.assertStatus(200);
        assert.deepEqual(orders.body().data, { all: 2, unread: 1, read: 1 }, "the read-state filter is the tabs' own");
    });

    test("searches what a notification names, folded, in the list and the counts", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        await seedNotification(admin.id, { params: { number: "1042", customer: "سارا كريمي" } });
        await seedNotification(admin.id, { params: { number: "2077", customer: "Reza" } });
        await seedNotification(admin.id, {
            type: "product.low_stock",
            titleKey: "notifications.low_stock.title",
            params: { name: "Galaxy S24", quantity: 2 },
            entityKind: "product",
        });

        const persian = await client.get(URL).qs({ q: "سارا کریمی" }).loginAs(admin);
        persian.assertStatus(200);
        persian.assertAgainstApiSpec();
        assert.deepEqual(
            persian.body().data.map((row: { params: { number?: string } }) => row.params.number),
            ["1042"],
            "Arabic kaf / yeh fold to Persian, every word must match",
        );

        const number = await client.get(URL).qs({ q: "2077" }).loginAs(admin);
        assert.lengthOf(number.body().data, 1);

        const counts = await client.get(`${URL}/counts`).qs({ q: "galaxy" }).loginAs(admin);
        counts.assertAgainstApiSpec();
        assert.deepEqual(counts.body().data, { all: 1, unread: 1, read: 0 });

        const none = await client.get(URL).qs({ q: "100%" }).loginAs(admin);
        assert.lengthOf(none.body().data, 0, "LIKE wildcards are literal");
    });

    test("bulk marks read and unread, deletes, and skips another admin's ids", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const other = await UserFactory.apply("owner").create();
        const a = await seedNotification(admin.id);
        const b = await seedNotification(admin.id, { readAt: DateTime.utc().minus({ days: 1 }) });
        const c = await seedNotification(admin.id);
        const theirs = await seedNotification(other.id);
        const bulk = (action: string, ids: (bigint | number)[]) =>
            client
                .post(`${URL}/bulk`)
                .json({ action, ids: ids.map(Number) })
                .loginAs(admin);

        const read = await bulk("read", [a.id, b.id, theirs.id]);
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        assert.deepEqual(read.body().data, { action: "read", updated: 1 });
        await b.refresh();
        assert.isTrue(b.readAt!.diffNow("hours").hours < -12, "an already-read row keeps its first read time");
        await theirs.refresh();
        assert.isNull(theirs.readAt);

        const unread = await bulk("unread", [a.id, b.id, c.id]);
        assert.deepEqual(unread.body().data, { action: "unread", updated: 2 });
        const counts = await client.get(`${URL}/counts`).loginAs(admin);
        assert.deepEqual(counts.body().data, { all: 3, unread: 3, read: 0 });

        const deleted = await bulk("delete", [a.id, theirs.id]);
        deleted.assertAgainstApiSpec();
        assert.deepEqual(deleted.body().data, { action: "delete", updated: 1 });
        assert.isNull(await AdminNotification.find(a.id));
        assert.isNotNull(await AdminNotification.find(theirs.id));

        (await bulk("archive", [c.id])).assertStatus(422);
        (await bulk("read", [])).assertStatus(422);
        (await client.post(`${URL}/bulk`).json({ action: "read", ids: [Number(c.id)] })).assertStatus(401);
    });
});

test.group("admin notification producers", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await AdminNotification.query().delete();
    });

    test("placing an order notifies every admin of the shop", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const second = await UserFactory.apply("owner").create();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });

        const res = await client.post(`/api/v1/admin/orders/${order.id}/status`).loginAs(admin).json({ to_status: "pending" });
        res.assertStatus(200);

        const rows = await AdminNotification.query().where("type", "order.placed");
        assert.sameMembers(
            rows.map((r) => Number(r.userId)),
            [Number(admin.id), Number(second.id)],
        );
        assert.equal(Number(rows[0]?.entityId), Number(order.id));
        assert.equal(rows[0]?.params.customer, "");
    });

    test("an online order needs attention only once it is paid, and a reader's own never does", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const second = await UserFactory.apply("owner").create();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const place = async (code: string) => {
            const order = await makeDraftOrder({ productId: Number(product.id), quantity: 1, price: 1_000_000 });
            await order.merge({ paymentMethodCodeSnapshot: code }).save();
            const res = await client
                .post(`/api/v1/admin/orders/${order.id}/status`)
                .loginAs(admin)
                .json({ to_status: "pending" });
            res.assertStatus(200);
            return order;
        };
        const attentionFor = async (reader: typeof admin) => {
            const res = await client.get(URL).loginAs(reader);
            res.assertStatus(200);
            res.assertAgainstApiSpec();
            return new Map(
                (res.body().data as { type: string; entity_id: number; attention: boolean }[])
                    .filter((row) => row.type === "order.placed")
                    .map((row) => [row.entity_id, row.attention]),
            );
        };
        const cod = await place("cod");
        const online = await place("zarinpal");
        assert.deepEqual(Object.fromEntries(await attentionFor(second)), { [Number(cod.id)]: true, [Number(online.id)]: false });

        await online.refresh();
        await orderStateMachine.transition(online, OrderStatus.Processing, { reason: "paid" });
        assert.isTrue((await attentionFor(second)).get(Number(online.id)));
        assert.isFalse((await attentionFor(admin)).get(Number(online.id)), "the reader placed it");
    });

    test("an order notification names the customer from the billing address", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const order = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        await addBillingAddress(order.id, { firstName: "Mina", lastName: "Karimi", phone: "09121234567" });

        const res = await client.post(`/api/v1/admin/orders/${order.id}/status`).loginAs(admin).json({ to_status: "pending" });
        res.assertStatus(200);

        const row = await AdminNotification.query().where("type", "order.placed").firstOrFail();
        assert.equal(row.params.customer, "Mina Karimi");
    });

    test("crossing the low-stock threshold notifies once while unread", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        await InventoryItem.query().where("product_id", String(product.id)).update({ stock_quantity: 6, low_stock_threshold: 5 });

        const first = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 2, price: 1_000_000 });
        await client.post(`/api/v1/admin/orders/${first.id}/status`).loginAs(admin).json({ to_status: "pending" });
        const second = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
        await client.post(`/api/v1/admin/orders/${second.id}/status`).loginAs(admin).json({ to_status: "pending" });

        const rows = await AdminNotification.query().where("type", "product.low_stock");
        assert.lengthOf(rows, 1);
        assert.equal(rows[0]?.dedupeKey, `low_stock:product:${product.id}`);
        assert.equal(rows[0]?.params.stock, 4);
    });

    test("a new storefront review notifies admins", async ({ client, assert }) => {
        await UserFactory.apply("owner").create();
        const product = await createTaxableProduct({ regularPrice: 1_000_000 });
        const res = await client.post(`/api/v1/products/${product.id}/reviews`).json({
            reviewer_name: "Mina",
            reviewer_email: "mina@example.com",
            body: "Great product, would buy again.",
            rating: 5,
        });
        res.assertStatus(201);
        const review = await ProductReview.query().orderBy("id", "desc").firstOrFail();
        const row = await AdminNotification.query().where("type", "review.pending").firstOrFail();
        assert.equal(Number(row.entityId), Number(review.id));
        assert.equal(row.params.reviewer, "Mina");
    });
});
