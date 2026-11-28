import drive from "@adonisjs/drive/services/main";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { UserFactory } from "#factories/user_factory";
import AdminNotification from "#models/admin_notification";
import Customer from "#models/customer";
import Order from "#models/order";
import OrderAddress from "#models/order_address";
import OrderExport from "#models/order_export";
import { runOrderExport } from "#services/order_export/order_export_runner";
import { orderExportSettings } from "#services/order_export/orders_export_query";
import { mintSignedUrl } from "#services/product_export/export_signed_url";
import { createTaxableProduct } from "#tests/helpers/cart";
import { makeDraftOrder, resetPhase05 } from "#tests/helpers/orders";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

const SYNC_URL = "/api/v1/admin/orders/export";
const QUEUE_URL = "/api/v1/admin/orders/exports";
const OTHER_TENANT_ID = 900_031;

async function adminUser(email?: string) {
    const admin = await UserFactory.apply("admin")
        .merge(email ? { email } : {})
        .create();
    await Customer.create({ userId: admin.id, firstName: "Admin", lastName: "User", countryDefault: "IR" });
    return admin;
}

/** Two orders: one `processing` with a Persian billing name, one draft whose name is a formula. */
async function seedOrders() {
    const product = await createTaxableProduct({ regularPrice: 1_000_000 });
    const a = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 2, price: 1_000_000 });
    const b = await makeDraftOrder({ customerId: null, productId: Number(product.id), quantity: 1, price: 1_000_000 });
    await OrderAddress.create({
        orderId: a.id,
        kind: "billing",
        firstName: "سارا",
        lastName: "احمدی",
        city: "تهران",
        country: "IR",
        addressLine1: "خیابان آزادی",
    } as never);
    await OrderAddress.create({
        orderId: b.id,
        kind: "billing",
        firstName: '=HYPERLINK("http://evil")',
        lastName: "",
        city: "Shiraz",
        country: "IR",
        addressLine1: "Street",
    } as never);
    await Order.query().where("id", Number(a.id)).update({ status: "processing" });
    return { a, b };
}

async function readExportFile(row: OrderExport): Promise<string> {
    return drive.use("exports").get(row.filePath!);
}

async function ensureOtherTenant(): Promise<void> {
    const su = db.connection();
    const now = DateTime.utc().toSQL()!;
    const plan = await su.from("plans").where("key", "starter").firstOrFail();
    await su
        .table("tenants")
        .insert({
            id: OTHER_TENANT_ID,
            slug: "export-other",
            name: "Other Shop",
            status: "active",
            plan_id: Number(plan.id),
            db_tier: "shared",
            template_key: "default",
            currency_code: "IRR",
            primary_locale: "fa",
            created_at: now,
            updated_at: now,
        })
        .onConflict("id")
        .ignore();
}

test.group("Orders export — sync/queue threshold", (group) => {
    const original = orderExportSettings.syncMaxRows;
    group.each.setup(async () => {
        await resetPhase05();
        await OrderExport.query().delete();
        return () => {
            orderExportSettings.syncMaxRows = original;
        };
    });

    test("GET answers 409 E_EXPORT_QUEUE_REQUIRED above the ceiling and queues nothing", async ({ client, assert }) => {
        const admin = await adminUser();
        await seedOrders();
        orderExportSettings.syncMaxRows = 1;
        const res = await client.get(SYNC_URL).loginAs(admin);
        res.assertStatus(409);
        const error = res.body().errors[0];
        assert.equal(error.code, "E_EXPORT_QUEUE_REQUIRED");
        assert.equal(error.total, 2);
        assert.equal(error.sync_max_rows, 1);
        assert.lengthOf(await OrderExport.all(), 0);
    });

    test("GET still downloads immediately at exactly the ceiling", async ({ client, assert }) => {
        const admin = await adminUser();
        await seedOrders();
        orderExportSettings.syncMaxRows = 2;
        const res = await client.get(SYNC_URL).loginAs(admin);
        res.assertStatus(200);
        assert.match(res.header("content-type") ?? "", /^text\/csv/);
        assert.equal(res.header("x-export-total"), "2");
    });

    test("the threshold applies to the filtered count, not the shop's total", async ({ client }) => {
        const admin = await adminUser();
        await seedOrders();
        orderExportSettings.syncMaxRows = 1;
        const res = await client.get(SYNC_URL).qs({ "filter[]": "status:eq:processing" }).loginAs(admin);
        res.assertStatus(200);
    });
});

test.group("POST /api/v1/admin/orders/exports", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await OrderExport.query().delete();
        await AdminNotification.query().delete();
    });

    test("requires authentication", async ({ client }) => {
        const res = await client.post(QUEUE_URL);
        res.assertStatus(401);
    });

    test("requires the admin role", async ({ client }) => {
        const shopper = await UserFactory.create();
        const res = await client.post(QUEUE_URL).loginAs(shopper);
        res.assertStatus(403);
    });

    test("rejects unknown query keys like the list endpoint", async ({ client }) => {
        const admin = await adminUser();
        const res = await client.post(QUEUE_URL).qs({ nope: "1" }).loginAs(admin);
        res.assertStatus(422);
    });

    test("queues the export, runs the job and stores a CSV identical to the sync download", async ({ client, assert }) => {
        const admin = await adminUser();
        await seedOrders();
        const res = await client.post(QUEUE_URL).header("accept-language", "fa").loginAs(admin);
        res.assertStatus(202);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.status, "completed");
        assert.equal(data.total_rows, 2);
        assert.equal(data.processed_rows, 2);
        assert.isTrue(data.is_downloadable);

        const row = await OrderExport.findOrFail(data.id);
        assert.equal(Number(row.tenantId), TEST_TENANT_ID);
        assert.equal(Number(row.userId), Number(admin.id));
        assert.equal(row.filePath, `orders-${row.id}-export.csv`);

        const sync = await client.get(SYNC_URL).header("accept-language", "fa").loginAs(admin);
        sync.assertStatus(200);
        assert.equal(await readExportFile(row), sync.text());
    });

    test("the queued CSV keeps the BOM, localizes statuses and guards formula cells", async ({ client, assert }) => {
        const admin = await adminUser();
        await seedOrders();
        const res = await client.post(QUEUE_URL).header("accept-language", "fa").loginAs(admin);
        res.assertStatus(202);
        const text = await readExportFile(await OrderExport.findOrFail(res.body().data.id));
        assert.isTrue(text.startsWith("﻿"));
        const lines = text.slice(1).trimEnd().split("\r\n");
        assert.isTrue(lines[0]!.startsWith("order_number,status,"));
        assert.lengthOf(lines, 3);
        assert.isTrue(lines.some((line) => line.includes("سارا احمدی") && line.includes("در حال پردازش")));
        assert.isTrue(lines.some((line) => line.includes(`"'=HYPERLINK(""http://evil"")"`)));
        assert.isFalse(lines.some((line) => /,=HYPERLINK/.test(line)));
    });

    test("replays the list's filter grammar and the request locale", async ({ client, assert }) => {
        const admin = await adminUser();
        await seedOrders();
        const res = await client
            .post(QUEUE_URL)
            .qs({ "filter[]": "status:eq:processing" })
            .header("accept-language", "en")
            .loginAs(admin);
        res.assertStatus(202);
        assert.equal(res.body().data.total_rows, 1);
        assert.equal(res.body().data.locale, "en");
        const lines = (await readExportFile(await OrderExport.findOrFail(res.body().data.id))).trimEnd().split("\r\n");
        assert.lengthOf(lines, 2);
        assert.include(lines[1]!, "Processing");
    });

    test("notifies the owner through the bell when the export is ready", async ({ client, assert }) => {
        const admin = await adminUser();
        const colleague = await adminUser("colleague@calibra.dev");
        await seedOrders();
        const res = await client.post(QUEUE_URL).loginAs(admin);
        res.assertStatus(202);
        const notifications = await AdminNotification.query().where("entity_kind", "order_export");
        assert.lengthOf(notifications, 1);
        const [notification] = notifications;
        assert.equal(Number(notification!.userId), Number(admin.id));
        assert.notEqual(Number(notification!.userId), Number(colleague.id));
        assert.equal(notification!.type, "export.finished");
        assert.equal(notification!.titleKey, "notifications.order_export_finished.title");
        assert.equal(Number(notification!.entityId), res.body().data.id);
        assert.deepEqual(notification!.params, { rows: 2 });
    });

    test("is idempotent while an identical export is in flight", async ({ client, assert }) => {
        const admin = await adminUser();
        await seedOrders();
        const first = await client.post(QUEUE_URL).qs({ "filter[]": "status:eq:processing" }).loginAs(admin);
        first.assertStatus(202);
        const id = first.body().data.id;
        await OrderExport.query().where("id", id).update({ status: "running" });

        const again = await client.post(QUEUE_URL).qs({ "filter[]": "status:eq:processing" }).loginAs(admin);
        again.assertStatus(200);
        again.assertAgainstApiSpec();
        assert.equal(again.body().data.id, id);
        assert.lengthOf(await OrderExport.all(), 1);

        const differentView = await client.post(QUEUE_URL).loginAs(admin);
        differentView.assertStatus(202);
        assert.notEqual(differentView.body().data.id, id);

        await OrderExport.query().where("id", id).update({ status: "completed" });
        const afterFinish = await client.post(QUEUE_URL).qs({ "filter[]": "status:eq:processing" }).loginAs(admin);
        afterFinish.assertStatus(202);
        assert.notEqual(afterFinish.body().data.id, id);
    });

    test("an abandoned in-flight export fails instead of blocking the same view forever", async ({ client, assert }) => {
        const admin = await adminUser();
        await seedOrders();
        const first = await client.post(QUEUE_URL).qs({ "filter[]": "status:eq:processing" }).loginAs(admin);
        const id = first.body().data.id;
        const longAgo = DateTime.utc().minus({ hours: 3 }).toISO()!;
        await OrderExport.query().where("id", id).update({ status: "queued", created_at: longAgo });

        const again = await client.post(QUEUE_URL).qs({ "filter[]": "status:eq:processing" }).loginAs(admin);
        again.assertStatus(202);
        assert.notEqual(again.body().data.id, id);

        const shown = await client.get(`${QUEUE_URL}/${id}`).loginAs(admin);
        shown.assertStatus(200);
        assert.equal(shown.body().data.status, "failed");
    });
});

test.group("Order export job", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await OrderExport.query().delete();
        await AdminNotification.query().delete();
    });

    async function queuedRow(userId: bigint | number): Promise<OrderExport> {
        return OrderExport.create({
            tenantId: TEST_TENANT_ID,
            userId,
            status: "queued",
            query: { filter: {}, filterOr: {}, sort: [], q: null, trashed: false, country: [] },
            locale: "en",
            fingerprint: "f".repeat(64),
        });
    }

    test("runs a queued row to completion", async ({ assert }) => {
        const admin = await adminUser();
        await seedOrders();
        const row = await queuedRow(admin.id);
        await runInTestTenant(() => runOrderExport({ exportId: Number(row.id) }));
        await row.refresh();
        assert.equal(row.status, "completed");
        assert.equal(row.processedRows, 2);
        assert.isNotNull(row.downloadTokenHash);
        assert.isAbove(Number(row.fileSizeBytes), 0);
        assert.isTrue(row.isDownloadable);
    });

    test("a redelivered job does not run a finished export again", async ({ assert }) => {
        const admin = await adminUser();
        await seedOrders();
        const row = await queuedRow(admin.id);
        await runInTestTenant(() => runOrderExport({ exportId: Number(row.id) }));
        await row.refresh();
        const firstHash = row.downloadTokenHash;
        const firstFinished = row.finishedAt?.toISO();

        await runInTestTenant(() => runOrderExport({ exportId: Number(row.id) }));
        await row.refresh();
        assert.equal(row.downloadTokenHash, firstHash);
        assert.equal(row.finishedAt?.toISO(), firstFinished);
        assert.lengthOf(await AdminNotification.query().where("entity_kind", "order_export"), 1);
    });

    test("a missing row is a no-op", async ({ assert }) => {
        await runInTestTenant(() => runOrderExport({ exportId: 987_654 }));
        assert.lengthOf(await OrderExport.all(), 0);
    });
});

test.group("GET /api/v1/admin/orders/exports/:id (+ /download)", (group) => {
    group.each.setup(async () => {
        await resetPhase05();
        await OrderExport.query().delete();
        await ensureOtherTenant();
        return async () => {
            await db.connection().from("order_exports").where("tenant_id", OTHER_TENANT_ID).delete();
        };
    });

    async function finishedExport(client: ApiClient) {
        const admin = await adminUser();
        await seedOrders();
        const res = await client.post(QUEUE_URL).loginAs(admin);
        res.assertStatus(202);
        return { admin, id: res.body().data.id as number };
    }

    test("requires authentication", async ({ client }) => {
        const res = await client.get(`${QUEUE_URL}/1`);
        res.assertStatus(401);
    });

    test("shows the export with a fresh download token, and the token downloads the file", async ({ client, assert }) => {
        const { admin, id } = await finishedExport(client);
        const show = await client.get(`${QUEUE_URL}/${id}`).loginAs(admin);
        show.assertStatus(200);
        show.assertAgainstApiSpec();
        const token = show.body().download_token as string;
        assert.isString(token);

        const download = await client.get(`${QUEUE_URL}/${id}/download`).qs({ token }).loginAs(admin);
        download.assertStatus(200);
        assert.match(download.header("content-type") ?? "", /^text\/csv/);
        assert.match(download.header("content-disposition") ?? "", /attachment; filename="orders-\d{8}-\d{4}\.csv"/);
        assert.equal(download.text(), await readExportFile(await OrderExport.findOrFail(id)));
    });

    test("a forged token, or a valid token whose hash is not on the row, is refused", async ({ client }) => {
        const { admin, id } = await finishedExport(client);
        const forged = await client.get(`${QUEUE_URL}/${id}/download`).qs({ token: "not-a-real-token" }).loginAs(admin);
        forged.assertStatus(403);
        const unstored = mintSignedUrl(
            { userId: Number(admin.id), exportId: id, expiresAt: Date.now() + 60_000 },
            "order_export_download",
        );
        const res = await client.get(`${QUEUE_URL}/${id}/download`).qs({ token: unstored.token }).loginAs(admin);
        res.assertStatus(403);
    });

    test("a product export token can never download an order export", async ({ client }) => {
        const { admin, id } = await finishedExport(client);
        const productToken = mintSignedUrl({ userId: Number(admin.id), exportId: id, expiresAt: Date.now() + 60_000 });
        await OrderExport.query().where("id", id).update({ download_token_hash: productToken.hash });
        const res = await client.get(`${QUEUE_URL}/${id}/download`).qs({ token: productToken.token }).loginAs(admin);
        res.assertStatus(403);
    });

    test("an export that is not finished is 410 on download and has no token", async ({ client, assert }) => {
        const { admin, id } = await finishedExport(client);
        await OrderExport.query().where("id", id).update({ status: "running" });
        const show = await client.get(`${QUEUE_URL}/${id}`).loginAs(admin);
        show.assertStatus(200);
        assert.isNull(show.body().download_token);
        const res = await client.get(`${QUEUE_URL}/${id}/download`).qs({ token: "whatever-token" }).loginAs(admin);
        res.assertStatus(410);
    });

    test("an expired download window is 410", async ({ client }) => {
        const { admin, id } = await finishedExport(client);
        const token = (await client.get(`${QUEUE_URL}/${id}`).loginAs(admin)).body().download_token as string;
        await OrderExport.query()
            .where("id", id)
            .update({ download_expires_at: DateTime.utc().minus({ minutes: 1 }).toSQL() });
        const res = await client.get(`${QUEUE_URL}/${id}/download`).qs({ token }).loginAs(admin);
        res.assertStatus(410);
    });

    test("another admin of the same shop cannot see or download it", async ({ client }) => {
        const { admin, id } = await finishedExport(client);
        const token = (await client.get(`${QUEUE_URL}/${id}`).loginAs(admin)).body().download_token as string;
        const colleague = await adminUser("colleague@calibra.dev");
        (await client.get(`${QUEUE_URL}/${id}`).loginAs(colleague)).assertStatus(403);
        (await client.get(`${QUEUE_URL}/${id}/download`).qs({ token }).loginAs(colleague)).assertStatus(403);
    });

    test("another shop's export is a 404, even for the same user id", async ({ client }) => {
        const admin = await adminUser();
        const inserted = (await db
            .connection()
            .table("order_exports")
            .insert({
                tenant_id: OTHER_TENANT_ID,
                user_id: Number(admin.id),
                status: "completed",
                query: JSON.stringify({}),
                locale: "fa",
                fingerprint: "e".repeat(64),
                file_path: "orders-0-export.csv",
                download_token_hash: "x".repeat(64),
                download_expires_at: DateTime.utc().plus({ hours: 1 }).toSQL(),
            })
            .returning("id")) as Array<{ id: number | string }>;
        const foreignId = Number(inserted[0]!.id);
        (await client.get(`${QUEUE_URL}/${foreignId}`).loginAs(admin)).assertStatus(404);
        (await client.get(`${QUEUE_URL}/${foreignId}/download`).qs({ token: "whatever-token" }).loginAs(admin)).assertStatus(404);
    });
});
