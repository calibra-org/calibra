import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import Customer from "#models/customer";
import { orderFor } from "#tests/helpers/account";
import { createMember } from "#tests/helpers/members";
import { createDraft, resetSalesInvoices } from "#tests/helpers/sales_invoices";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

async function seedOtp(identifier: string, code: string): Promise<void> {
    await db
        .connection("postgres_admin")
        .table("otp_codes")
        .insert({
            tenant_id: TEST_TENANT_ID,
            identifier,
            channel: "sms",
            purpose: "login",
            code_hash: await hash.make(code),
            expires_at: DateTime.utc().plus({ minutes: 5 }).toSQL()!,
            attempts: 0,
            consumed_at: null,
            created_at: DateTime.utc().toSQL()!,
        });
}

async function signIn(client: ApiClient, phone: string): Promise<string> {
    await seedOtp(phone, "123456");
    const verify = await client.post("/api/v1/auth/otp/verify").json({ identifier: phone, code: "123456" });
    verify.assertStatus(200);
    return verify.body().data.token.value as string;
}

/**
 * OTP sign-in adopts a guest customer with the verified mobile (`docs/invoices.md` §5.1): a buyer a
 * member billed by phone gets one customer, not two, and sees what the shop sold them in «سفارش‌های من».
 */
test.group("Account / phone sign-in adopts the guest customer", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await db.connection("postgres_admin").from("otp_codes").where("tenant_id", TEST_TENANT_ID).delete();
    });

    test("the invoice customer is adopted and its paid order shows in the account", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: "09127770011", first_name: "نگار" } });
        const guest = await Customer.findOrFail(doc.customer_id);
        assert.isNull(guest.userId);
        const order = await orderFor(guest, { status: OrderStatus.Processing, phone: "09127770011" });
        await db
            .from("orders")
            .where("id", Number(order.id))
            .update({ created_via: "sales_invoice", date_paid_at: DateTime.utc().toSQL() });

        const token = await signIn(client, "09127770011");
        const me = await client.get("/api/v1/account/me").bearerToken(token);
        me.assertStatus(200);
        assert.equal(Number(me.body().customer.id), Number(guest.id));
        assert.equal(me.body().customer.first_name, "نگار");
        const count = await db.from("customers").where("phone", "+989127770011").count("* as n").first();
        assert.equal(Number(count.n), 1);
        await guest.refresh();
        assert.isNotNull(guest.userId);
        const audit = await db.from("admin_audit_log").where({ action: "customer.guest_adopted", entity_id: guest.id }).first();
        assert.isNotNull(audit);

        const orders = await client.get("/api/v1/account/orders").bearerToken(token);
        orders.assertStatus(200);
        assert.include(
            orders.body().data.map((row: { id: number }) => Number(row.id)),
            Number(order.id),
        );
    });

    test("with no guest for the phone a new customer is created as before", async ({ client, assert }) => {
        const token = await signIn(client, "09127770022");
        const me = await client.get("/api/v1/account/me").bearerToken(token);
        me.assertStatus(200);
        assert.equal(me.body().customer.phone, "+989127770022");
        assert.equal(me.body().customer.acquisition_channel ?? "otp", "otp");
    });
});
