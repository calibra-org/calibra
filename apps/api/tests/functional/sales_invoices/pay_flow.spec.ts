import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import Order from "#models/order";
import PaymentGateway from "#models/payment_gateway";
import type User from "#models/user";
import { deliveries, resetMessaging, restoreMessagingDefaults, setTenantSetting } from "#tests/helpers/messaging";
import { clickOutcome, configureMockGateway, followCallback, mockPayment, resetWithMockGateway } from "#tests/helpers/mock_psp";
import {
    dataOf,
    errorOf,
    eventTypes,
    type InvoiceBody,
    offer,
    pay,
    publicPath,
    redirectOf,
    resetSalesInvoices,
    SALES_INVOICES,
    stockOf,
    storedInvoice,
} from "#tests/helpers/sales_invoices";

/** The pay click to the settled sale, through the mock PSP (`docs/invoices.md` §4.4–4.7). */

async function setStock(productId: number, quantity: number): Promise<void> {
    await db.from("inventory_items").where("product_id", productId).update({ stock_quantity: quantity });
}

async function orderOf(id: number): Promise<Order> {
    return Order.findOrFail(Number((await storedInvoice(id)).order_id));
}

const attemptsOf = (orderId: number | bigint) => db.from("payment_attempts").where("order_id", Number(orderId)).orderBy("id");

const listedIds = async (client: ApiClient, owner: User) => {
    const res = await client.get("/api/v1/admin/orders").loginAs(owner);
    return dataOf<Array<{ id: number }>>(res.body()).map((row) => row.id);
};

test.group("Sales invoice payment", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetWithMockGateway();
        await resetMessaging();
        await limiter.clear(["memory"]);
        return () => restoreMessagingDefaults();
    });

    test("success: one paid order, a numbered invoice, stock taken, the team told", async ({ client, assert }) => {
        await setTenantSetting("notifications", "owner_new_order_email", true, "boolean");
        const { owner, gateway, productId, doc, token, url } = await offer(client);
        const before = await stockOf(productId);
        const res = await pay(client, token, Number(gateway.id), { key: "tab-1" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const redirect = redirectOf(res.body());

        const order = await orderOf(doc.id);
        assert.equal(order.status, "pending");
        assert.equal(Number(order.grandTotal), doc.grand_total);
        assert.equal(order.createdVia, "sales_invoice");
        assert.equal(await stockOf(productId), before - 2);
        assert.notInclude(await listedIds(client, owner), Number(order.id));
        assert.lengthOf(await deliveries({ type: "order_placed" }), 0);
        assert.lengthOf(await deliveries({ type: "owner_new_order" }), 0);
        assert.equal(mockPayment(redirect).amount, doc.grand_total);
        assert.equal(dataOf<{ state: string }>((await client.get(publicPath(token))).body()).state, "paying");

        const click = await clickOutcome(client, redirect, "success");
        const landing = await followCallback(client, click.location!);
        assert.equal(landing, `${url}?payment=success`);

        await order.refresh();
        assert.equal(order.status, "processing");
        assert.equal(order.createdAt.toMillis(), order.datePaidAt!.toMillis());
        const row = await storedInvoice(doc.id);
        assert.equal(row.status, "paid");
        assert.equal(row.kind, "invoice");
        assert.isNotNull(row.invoice_number);
        assert.equal(Number(row.proforma_number), doc.proforma_number);
        assert.equal(await stockOf(productId), before - 2);
        assert.include(await listedIds(client, owner), Number(order.id));
        assert.deepEqual(await eventTypes(doc.id), ["created", "sent", "pay_started", "paid", "converted"]);
        assert.lengthOf(await deliveries({ type: "owner_new_order" }), 1);

        const bell = await client.get("/api/v1/admin/notifications").loginAs(owner);
        bell.assertAgainstApiSpec();
        const notes = dataOf<Array<Record<string, any>>>(bell.body());
        assert.isUndefined(notes.find((note) => note.type === "order.placed"));
        const paidNote = notes.find((note) => note.type === "sales_invoice.paid")!;
        assert.equal(paidNote.entity_id, doc.id);
        assert.match(paidNote.title, /پیش‌فاکتور/);
        assert.notMatch(paidNote.title, /[{}٬,]/);
        assert.include(paidNote.body, "علی رضایی");

        const page = await client.get(publicPath(token));
        page.assertAgainstApiSpec();
        const seen = dataOf<Record<string, any>>(page.body());
        assert.equal(seen.state, "paid");
        assert.equal(seen.order_number, Number(order.orderNumber));
        const again = await pay(client, token, Number(gateway.id));
        again.assertStatus(409);
        assert.equal(errorOf(again.body()).code, "E_SALES_INVOICE_PAID");

        const detail = await client.get(`/api/v1/admin/orders/${order.id}`).loginAs(owner);
        detail.assertAgainstApiSpec();
        const admin = dataOf<Record<string, any>>(detail.body());
        assert.equal(admin.source, "sales_invoice");
        assert.deepEqual(admin.sales_invoice, { id: doc.id, kind: "invoice", number: Number(row.invoice_number) });
        assert.isNotNull(await db.from("admin_audit_log").where("action", "sales_invoice.paid").first());
        for (const table of ["sales_invoice_events", "admin_audit_log", "admin_notifications"]) {
            assert.notInclude(JSON.stringify(await db.from(table)), token);
        }
    });

    test("cancelled at the bank: the stock returns and the same page may try again", async ({ client, assert }) => {
        const { gateway, productId, doc, token, url } = await offer(client);
        const before = await stockOf(productId);
        const first = redirectOf((await pay(client, token, Number(gateway.id), { key: "tab-1" })).body());
        const landing = await followCallback(client, (await clickOutcome(client, first, "cancel")).location!);
        assert.equal(landing, `${url}?payment=failed&reason=psp_failed`);
        assert.equal(await stockOf(productId), before);
        const order = await orderOf(doc.id);
        assert.equal(order.status, "failed");
        const seen = dataOf<Record<string, any>>((await client.get(publicPath(token))).body());
        assert.equal(seen.state, "open");
        assert.deepEqual(seen.last_payment, { status: "failed", reason: "psp_failed" });

        const second = redirectOf((await pay(client, token, Number(gateway.id), { key: "tab-1" })).body());
        assert.notEqual(second, first);
        await followCallback(client, (await clickOutcome(client, second, "success")).location!);
        assert.equal((await storedInvoice(doc.id)).status, "paid");
        assert.equal(Number((await storedInvoice(doc.id)).order_id), Number(order.id), "one order per document");
        assert.equal(await stockOf(productId), before - 2);
    });

    test("a member cancelled or deleted the order: the same page pays through a new one", async ({ client, assert }) => {
        const { owner, gateway, doc, token } = await offer(client);
        const click = async () => redirectOf((await pay(client, token, Number(gateway.id), { key: "tab-1" })).body());
        const first = await click();
        const cancelled = await orderOf(doc.id);
        const moved = await client
            .post(`/api/v1/admin/orders/${cancelled.id}/status`)
            .loginAs(owner)
            .json({ to_status: "cancelled" });
        moved.assertStatus(200);

        const second = await click();
        assert.notEqual(second, first);
        const deleted = await orderOf(doc.id);
        assert.notEqual(Number(deleted.id), Number(cancelled.id));
        await followCallback(client, (await clickOutcome(client, second, "cancel")).location!);
        (await client.delete(`/api/v1/admin/orders/${deleted.id}`).loginAs(owner)).assertStatus(204);

        const third = await click();
        const last = await orderOf(doc.id);
        assert.notInclude([Number(cancelled.id), Number(deleted.id)], Number(last.id));
        await followCallback(client, (await clickOutcome(client, third, "success")).location!);
        assert.equal((await storedInvoice(doc.id)).status, "paid");
    });

    test("a double click replays the payment; a second device waits", async ({ client, assert }) => {
        const { gateway, doc, token } = await offer(client);
        const first = redirectOf((await pay(client, token, Number(gateway.id), { key: "tab-1" })).body());
        assert.equal(redirectOf((await pay(client, token, Number(gateway.id), { key: "tab-1" })).body()), first);
        const other = await pay(client, token, Number(gateway.id), { key: "tab-2" });
        other.assertStatus(409);
        const error = errorOf(other.body());
        assert.equal(error.code, "E_SALES_INVOICE_PAYMENT_PENDING");
        other.assertAgainstApiSpec();
        assert.isAtLeast(Number(error.retry_after), 30);
        assert.lengthOf(await attemptsOf((await orderOf(doc.id)).id), 1);
    });

    test("two clicks at once from two devices start one payment", async ({ client, assert }) => {
        const { gateway, productId, doc, token } = await offer(client);
        const before = await stockOf(productId);
        const results = await Promise.all(["a", "b"].map((key) => pay(client, token, Number(gateway.id), { key })));
        assert.deepEqual(results.map((res) => res.status()).toSorted(), [200, 409]);
        assert.lengthOf(await attemptsOf((await orderOf(doc.id)).id), 1);
        assert.equal(await stockOf(productId), before - 2);
    });

    test("refuses an expired document, a changed one and a gateway that is not online", async ({ client, assert }) => {
        const { owner, gateway, doc, token } = await offer(client);
        const stale = await pay(client, token, Number(gateway.id), { version: 7 });
        stale.assertStatus(409);
        assert.containsSubset(errorOf(stale.body()), { code: "E_SALES_INVOICE_CHANGED", version: 1 });
        for (const code of ["cod", "bank_transfer"]) {
            const offline = await PaymentGateway.findByOrFail("code", code);
            offline.enabled = true;
            await offline.save();
            const res = await pay(client, token, Number(offline.id));
            res.assertStatus(422);
            assert.equal(errorOf(res.body()).code, "E_PAYMENT_GATEWAY_INVALID");
        }
        await db
            .from("sales_invoices")
            .where("id", doc.id)
            .update({ expires_at: new Date(Date.now() - 1000) });
        const late = await pay(client, token, Number(gateway.id));
        late.assertStatus(410);
        assert.equal(errorOf(late.body()).code, "E_SALES_INVOICE_EXPIRED");
        assert.isNull((await storedInvoice(doc.id)).order_id);
        assert.lengthOf(await listedIds(client, owner), 0);
    });

    test("sold out: 200 stock_blocked, kept in the history, one bell, nothing held", async ({ client, assert }) => {
        const { gateway, productId, doc, token } = await offer(client);
        await setStock(productId, 1);
        for (let click = 0; click < 2; click += 1) {
            const res = await pay(client, token, Number(gateway.id), { key: "tab-1" });
            res.assertStatus(200);
            res.assertAgainstApiSpec();
            const body = dataOf<{ outcome: string; lines: unknown[] }>(res.body());
            assert.equal(body.outcome, "stock_blocked");
            assert.lengthOf(body.lines, 1);
        }
        assert.equal(await stockOf(productId), 1);
        assert.isNull((await storedInvoice(doc.id)).order_id);
        assert.lengthOf(await db.from("orders"), 0);
        assert.deepEqual(await eventTypes(doc.id), ["created", "sent", "pay_blocked_stock", "pay_blocked_stock"]);
        const bells = await db.from("admin_notifications").where("type", "sales_invoice.stock_blocked");
        assert.lengthOf(bells, 1);

        await setStock(productId, 5);
        redirectOf((await pay(client, token, Number(gateway.id), { key: "tab-1" })).body());
        assert.equal(await stockOf(productId), 3);
    });

    test("a product that left the shop, or lost its stock row, blocks the same way", async ({ client, assert }) => {
        const { gateway, productId, token } = await offer(client);
        await db.from("inventory_items").where("product_id", productId).delete();
        const missing = dataOf<{ outcome: string; lines: Array<{ name: string }> }>(
            (await pay(client, token, Number(gateway.id))).body(),
        );
        assert.equal(missing.outcome, "stock_blocked");
        assert.lengthOf(missing.lines, 1);
        await db.from("products").where("id", productId).update({ deleted_at: new Date() });
        const gone = dataOf<{ outcome: string }>((await pay(client, token, Number(gateway.id))).body());
        assert.equal(gone.outcome, "stock_blocked");
        const page = dataOf<Record<string, any>>((await client.get(publicPath(token))).body());
        assert.equal(page.lines[0].issue, "unavailable");
        assert.isNull(page.lines[0].product_slug);
        assert.isNull(page.lines[1].issue);
    });

    test("a gateway that cannot start: 200 init_failed, the stock back, the try kept", async ({ client, assert }) => {
        const { gateway, productId, doc, token } = await offer(client);
        const before = await stockOf(productId);
        await configureMockGateway({ api_base_url: "http://127.0.0.1:9", timeout_ms: 500 });
        const res = await pay(client, token, Number(gateway.id), { key: "tab-1" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(dataOf<{ outcome: string }>(res.body()).outcome, "init_failed");
        assert.equal(await stockOf(productId), before);
        const order = await orderOf(doc.id);
        assert.equal(order.status, "failed");
        const attempts = await attemptsOf(order.id);
        assert.lengthOf(attempts, 1);
        assert.equal(attempts[0].status, "failed");
        assert.deepEqual(await eventTypes(doc.id), ["created", "sent", "pay_started", "pay_failed"]);
        await configureMockGateway();
        redirectOf((await pay(client, token, Number(gateway.id), { key: "tab-1" })).body());
    });

    test("an edit between tries rebuilds the same order from the new version", async ({ client, assert }) => {
        const { owner, gateway, productId, doc, token } = await offer(client);
        const before = await stockOf(productId);
        const first = redirectOf((await pay(client, token, Number(gateway.id))).body());
        await followCallback(client, (await clickOutcome(client, first, "cancel")).location!);
        const order = await orderOf(doc.id);
        await db
            .from("orders")
            .where("id", Number(order.id))
            .update({ created_at: new Date("2026-01-01") });

        const edited = await client
            .put(`${SALES_INVOICES}/${doc.id}`)
            .loginAs(owner)
            .json({
                expected_version: 1,
                lines: [{ id: doc.lines[0]!.id, kind: "product", product_id: productId, quantity_milli: 5000 }],
            });
        edited.assertStatus(200);
        const total = dataOf<InvoiceBody>(edited.body()).grand_total;
        redirectOf((await pay(client, token, Number(gateway.id), { version: 2 })).body());
        const rebuilt = await orderOf(doc.id);
        assert.equal(Number(rebuilt.id), Number(order.id));
        assert.equal(Number(rebuilt.orderNumber), Number(order.orderNumber));
        assert.equal(Number(rebuilt.grandTotal), total);
        assert.isAbove(rebuilt.createdAt.toMillis(), Date.now() - 60_000);
        assert.lengthOf(await db.from("order_line_items").where("order_id", Number(order.id)), 1);
        assert.equal(await stockOf(productId), before - 5);
    });

    test("check-payment settles a payment whose customer never came back", async ({ client, assert }) => {
        const { owner, gateway, doc, token } = await offer(client);
        const check = () => client.post(`${SALES_INVOICES}/${doc.id}/check-payment`).loginAs(owner);
        const idle = await check();
        idle.assertStatus(409);
        assert.equal(errorOf(idle.body()).code, "E_SALES_INVOICE_NOT_PAYING");
        (await client.post(`${SALES_INVOICES}/${doc.id}/check-payment`)).assertStatus(401);

        const redirect = redirectOf((await pay(client, token, Number(gateway.id))).body());
        await db
            .from("sales_invoices")
            .where("id", doc.id)
            .update({ pay_lock_until: new Date(Date.now() - 60_000) });
        const cancel = await client.post(`${SALES_INVOICES}/${doc.id}/cancel`).loginAs(owner).json({});
        cancel.assertStatus(409);
        assert.equal((await clickOutcome(client, redirect, "bank_timeout")).location, null);

        const settled = await check();
        settled.assertStatus(200);
        settled.assertAgainstApiSpec();
        assert.equal(dataOf<InvoiceBody>(settled.body()).state, "paid");
        assert.isNotNull(await db.from("admin_audit_log").where("action", "sales_invoice.check_payment").first());
    });

    test("the order's own pay routes refuse a document order", async ({ client, assert }) => {
        const { gateway, doc, token } = await offer(client);
        const redirect = redirectOf((await pay(client, token, Number(gateway.id))).body());
        await followCallback(client, (await clickOutcome(client, redirect, "cancel")).location!);
        const { orderKey } = await orderOf(doc.id);
        for (const path of [`/api/v1/checkout/orders/${orderKey}/pay`, "/api/v1/payment/init"]) {
            const res = await client.post(path).json({ payment_gateway_id: Number(gateway.id), order_key: orderKey });
            res.assertStatus(409);
            assert.include(JSON.stringify(res.body()), "E_ORDER_NOT_PAYABLE");
        }
    });
});
