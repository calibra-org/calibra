import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import SalesInvoice from "#models/sales_invoice";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import { sweepSalesInvoices } from "#services/sales_invoices/sweep";
import { currentTrx } from "#services/tenant_context";
import { deliveries, resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import { clickOutcome, pathOf, resetWithMockGateway } from "#tests/helpers/mock_psp";
import {
    dataOf,
    errorOf,
    eventTypes,
    offer,
    pay,
    payThrough,
    publicPath,
    redirectOf,
    resetSalesInvoices,
    SALES_INVOICES,
    storedInvoice,
} from "#tests/helpers/sales_invoices";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/** Two things at once on one document (`docs/invoices.md` §4.5), and a paid listener that fails (§4.6). */
test.group("Sales invoice races", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetWithMockGateway();
        await resetMessaging();
        await limiter.clear(["memory"]);
        return () => restoreMessagingDefaults();
    });

    test("the callback, a repeated callback and check-payment settle it once", async ({ client, assert }) => {
        const { owner, gateway, doc, token } = await offer(client);
        const redirect = redirectOf((await pay(client, token, Number(gateway.id))).body());
        const { location } = await clickOutcome(client, redirect, "success");
        const answers = await Promise.all([
            client.get(pathOf(location!)).redirects(0),
            client.get(pathOf(location!)).redirects(0),
            client.post(`${SALES_INVOICES}/${doc.id}/check-payment`).loginAs(owner),
        ]);
        assert.deepEqual(
            answers.slice(0, 2).map((res) => res.status()),
            [302, 302],
        );
        assert.include([200, 409], answers[2]!.status());
        assert.equal((await storedInvoice(doc.id)).status, "paid");
        const types = await eventTypes(doc.id);
        assert.lengthOf(
            types.filter((type) => type === "paid"),
            1,
        );
        const counter = await db.from("tenant_number_counters").where("kind", "sales_invoice").firstOrFail();
        assert.equal(Number(counter.next_value) - 1, Number((await storedInvoice(doc.id)).invoice_number));
    });

    test("the same page clicking again while the bank verifies replays, and the payment settles", async ({
        client,
        assert,
        cleanup,
    }) => {
        const { gateway, doc, token } = await offer(client);
        const click = () => pay(client, token, Number(gateway.id), { key: "tab-1" });
        const redirect = redirectOf((await click()).body());
        const { location } = await clickOutcome(client, redirect, "success");

        /** The callback holds the attempt and the order here; the click arrives and takes the document. */
        const adapter = paymentAdapterRegistry.get("mock");
        const verify = adapter.verify!;
        cleanup(() => {
            adapter.verify = verify;
        });
        let again: ReturnType<typeof click> | undefined;
        adapter.verify = async function (this: typeof adapter, input) {
            again = click();
            void again.catch(() => undefined);
            await new Promise((resolve) => setTimeout(resolve, 700));
            return verify.call(this, input);
        };

        (await client.get(pathOf(location!)).redirects(0)).assertStatus(302);
        const replayed = await again!;
        replayed.assertStatus(200);
        assert.equal(redirectOf(replayed.body()), redirect);
        assert.equal((await storedInvoice(doc.id)).status, "paid", "settled by the callback, not left to the sweep");
    });

    test("a cancel and a pay click at once: exactly one wins", async ({ client, assert }) => {
        const { owner, gateway, doc, token } = await offer(client);
        const [paid, cancelled] = await Promise.all([
            pay(client, token, Number(gateway.id)),
            client.post(`${SALES_INVOICES}/${doc.id}/cancel`).loginAs(owner).json({}),
        ]);
        assert.deepEqual([paid.status(), cancelled.status()].toSorted(), [200, 409]);
        const row = await storedInvoice(doc.id);
        assert.equal(row.status, cancelled.status() === 200 ? "cancelled" : "open");
        if (paid.status() === 409) assert.equal(errorOf(paid.body()).code, "E_SALES_INVOICE_NOT_PAYABLE");
    });

    test("a paid listener that fails never fails the payment, and the sweep repairs it", async ({ client, assert, cleanup }) => {
        const offered = await offer(client);
        const { doc, token, url } = offered;
        /** Settling hits a database error, which would abort the whole payment without its savepoint. */
        const save = SalesInvoice.prototype.save;
        const restore = () => {
            SalesInvoice.prototype.save = save;
        };
        cleanup(restore);
        SalesInvoice.prototype.save = async function (this: SalesInvoice) {
            if (this.status === "paid") {
                /** Long enough for anything running beside it to write inside its savepoint. */
                await new Promise((resolve) => setTimeout(resolve, 300));
                await currentTrx().rawQuery("SELECT 1 / 0");
            }
            return save.call(this);
        };

        assert.equal(await payThrough(client, offered), `${url}?payment=success`);
        const row = await storedInvoice(doc.id);
        assert.equal(row.status, "open");
        const order = await db.from("orders").where("id", row.order_id).firstOrFail();
        assert.equal(order.status, "processing");
        assert.notInclude(await eventTypes(doc.id), "paid");
        assert.lengthOf(await deliveries({ type: "order_paid" }), 1, "the shopper's SMS is not undone with the settling");
        assert.equal(dataOf<{ state: string }>((await client.get(publicPath(token))).body()).state, "paid");
        const again = await pay(client, token, Number(offered.gateway.id));
        again.assertStatus(409);
        assert.equal(errorOf(again.body()).code, "E_SALES_INVOICE_PAID");

        assert.deepEqual(await sweepSalesInvoices({ tenantId: TEST_TENANT_ID }), { reminded: 0, repaired: 0, failed: 1 });
        restore();
        assert.deepEqual(await sweepSalesInvoices({ tenantId: TEST_TENANT_ID }), { reminded: 0, repaired: 1, failed: 0 });
        const repaired = await storedInvoice(doc.id);
        assert.equal(repaired.status, "paid");
        assert.equal(Number(repaired.invoice_number), 1000);
        assert.deepEqual(await sweepSalesInvoices({ tenantId: TEST_TENANT_ID }), { reminded: 0, repaired: 0, failed: 0 });
    });
});
