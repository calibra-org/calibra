import cache from "@adonisjs/cache/services/main";
import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { OrderStatus } from "#enums/order_status";
import type Customer from "#models/customer";
import type User from "#models/user";
import { staffShopsSummary } from "#services/accounts/staff_shops_summary";
import { countExport } from "#services/ai/export";
import { resolveRefs } from "#services/support/linked_refs";
import { currentTrx } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";
import { createShopper, orderFor } from "#tests/helpers/account";
import { resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import { resetWithMockGateway } from "#tests/helpers/mock_psp";
import { offer, pay, payThrough, redirectOf, resetSalesInvoices, storedInvoice } from "#tests/helpers/sales_invoices";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * An unpaid document's order exists only for the payment engine (`docs/invoices.md` §4.2): every
 * place that lists, counts or sums orders must answer exactly as if it were not there.
 */

/** Every value that moves on its own between two identical reads. */
const VOLATILE = new Set(["generated_at", "last_seen_at", "server_time", "as_of", "updated_at", "last_active_at", "from", "to"]);

function stable(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(stable);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
        Object.entries(value)
            .filter(([key]) => !VOLATILE.has(key))
            .map(([key, item]) => [key, stable(item)]),
    );
}

async function surfaces(client: ApiClient, owner: User, shopper: User, customer: Customer, orderId: number) {
    await cache.clear();
    const id = Number(customer.id);
    const out: Record<string, unknown> = {};
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const admin = [
        "/orders",
        "/orders/counts",
        "/orders/export",
        "/customers",
        "/customers/counts",
        `/customers/${id}`,
        `/customers/${id}/stats`,
        `/customers/${id}/timeline`,
        `/orders/${orderId}/customer-stats`,
        `/sales-invoices/customer-match?phone=${customer.phone}`,
        "/insights/customers",
        "/insights/regional/provinces",
        "/reports/dashboard",
        `/reports/orders?date_from=${day(-7)}&date_to=${day(1)}`,
        `/reports/top-products?date_from=${day(-7)}&date_to=${day(1)}`,
    ];
    for (const path of admin) {
        const res = await client.get(`/api/v1/admin${path}`).loginAs(owner);
        if (res.status() !== 200) throw new Error(`${path} answered ${res.status()}: ${res.text()}`);
        out[path] = path.endsWith("export") ? res.text() : stable(res.body());
    }
    for (const path of ["", "/counts"]) {
        const res = await client.get(`/api/v1/account/orders${path}`).loginAs(shopper);
        res.assertStatus(200);
        out[`account${path}`] = stable(res.body());
    }
    out.shop_switcher = stable(await staffShopsSummary(Number(owner.accountId), null));
    await forEachTenant(async () => {
        out.mcp_export = await countExport(currentTrx(), {});
    }, TEST_TENANT_ID);
    return out;
}

test.group("Unpaid sales invoice orders stay out of sight", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetWithMockGateway();
        await resetMessaging();
        await limiter.clear(["memory"]);
        return () => restoreMessagingDefaults();
    });

    test("no list, count or report changes until the document is paid", async ({ client, assert }) => {
        const { user, customer, phone } = await createShopper();
        const real = await orderFor(customer, { status: OrderStatus.Processing });
        const offered = await offer(client, { customer_id: Number(customer.id), buyer: { phone, first_name: "Sara" } });
        const read = () => surfaces(client, offered.owner, user, customer, Number(real.id));
        const before = await read();

        redirectOf((await pay(client, offered.token, Number(offered.gateway.id))).body());
        const hidden = Number((await storedInvoice(offered.doc.id)).order_id);
        const order = await db.from("orders").where("id", hidden).firstOrFail();
        assert.equal(Number(order.customer_id), Number(customer.id));
        const paying = await read();
        for (const [surface, value] of Object.entries(before)) assert.deepEqual(paying[surface], value, surface);

        (await client.get(`/api/v1/account/orders/${hidden}`).loginAs(user)).assertStatus(404);
        await forEachTenant(async () => {
            const [ref] = await resolveRefs(currentTrx(), TEST_TENANT_ID, [{ kind: "order", id: hidden }]);
            assert.isFalse(ref!.exists);
            const attempt = await currentTrx().from("payment_attempts").where("order_id", hidden).firstOrFail();
            const [payment] = await resolveRefs(currentTrx(), TEST_TENANT_ID, [{ kind: "payment", id: Number(attempt.id) }]);
            assert.deepInclude(payment, { exists: true, label: null });
        }, TEST_TENANT_ID);

        await db.from("payment_attempts").where("order_id", hidden).update({ status: "failed" });
        await payThrough(client, offered);
        const paid = await read();
        for (const surface of ["/orders", "/orders/counts", "account", "account/counts", "/reports/dashboard"]) {
            assert.notDeepEqual(paid[surface], before[surface], `${surface} counts the paid order`);
        }
        (await client.get(`/api/v1/account/orders/${hidden}`).loginAs(user)).assertStatus(200);
    });
});
