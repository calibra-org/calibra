import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { randomUUID } from "node:crypto";

import Customer from "#models/customer";
import { createShopper } from "#tests/helpers/account";
import { createMember } from "#tests/helpers/members";
import { createDraft, dataOf, errorOf, markOpen, resetSalesInvoices, SALES_INVOICES } from "#tests/helpers/sales_invoices";

async function guest(phone: string, firstName = "", lastName = ""): Promise<Customer> {
    return Customer.create({
        userId: null,
        firstName,
        lastName,
        phone,
        countryDefault: "IR",
        isPayingCustomer: false,
        status: "active",
    });
}

/**
 * The buyer's customer (`docs/invoices.md` §5.1): found or created by phone on an explicit draft save,
 * never on a read; any typed form of a mobile matches the stored `+98…`; a shopper-linked customer
 * wins over a guest; a customer the document created follows its names until the first send and only
 * fills blanks after; a picked `customer_id` fills the buyer; and the editor's read-only match.
 */
test.group("Admin sales invoices / customers", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
    });

    test("any typed form of a mobile matches the customer stored as +98", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const stored = await guest("+989121234567", "علی", "رضایی");
        for (const typed of ["09121234567", "۰۹۱۲ ۱۲۳ ۴۵ ۶۷", "+98 912 123 4567", "00989121234567"]) {
            const doc = await createDraft(client, owner, { buyer: { phone: typed } });
            assert.equal(doc.customer_id, Number(stored.id), typed);
            assert.equal(doc.buyer.phone, "+989121234567");
            assert.isFalse(doc.customer_created_here);
        }
        const count = await db.from("customers").count("* as n").first();
        assert.equal(Number(count.n), 1);
    });

    test("a shopper-linked customer wins over a guest; no phone, no customer", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const { customer } = await createShopper();
        const e164 = `+98${customer.phone!.slice(1)}`;
        await db.from("customers").where("id", Number(customer.id)).update({ phone: e164 });
        await guest(e164, "مهمان");
        const doc = await createDraft(client, owner, { buyer: { phone: customer.phone } });
        assert.equal(doc.customer_id, Number(customer.id));

        const anonymous = await createDraft(client, owner, { buyer: { first_name: "بی‌شماره" } });
        assert.isNull(anonymous.customer_id);
    });

    test("a created customer follows the names until sent, then only fills blanks; reads never resolve", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const doc = await createDraft(client, owner, { buyer: { phone: "09127778899", first_name: "علي" } });
        assert.isTrue(doc.customer_created_here);
        const created = await Customer.findOrFail(doc.customer_id);
        assert.equal(created.firstName, "علي");
        assert.equal(created.acquisitionChannel, "sales_invoice");

        await client
            .put(`${SALES_INVOICES}/${doc.id}`)
            .loginAs(owner)
            .json({ buyer: { phone: "09127778899", first_name: "علی", last_name: "کریمی" } });
        await created.refresh();
        assert.equal(created.firstName, "علی");
        assert.equal(created.lastName, "کریمی");

        await markOpen(doc.id);
        await db.from("sales_invoices").where("id", doc.id).update({ sent_at: new Date() });
        const after = await client
            .put(`${SALES_INVOICES}/${doc.id}`)
            .loginAs(owner)
            .json({ buyer: { phone: "09127778899", first_name: "علیرضا", last_name: "کریمی" } });
        after.assertStatus(200);
        await created.refresh();
        assert.equal(created.firstName, "علی", "a sent document no longer renames its customer");

        const other = await createDraft(client, owner);
        await db
            .from("sales_invoices")
            .where("id", other.id)
            .update({ buyer: JSON.stringify({ phone: "+989120001111" }) });
        (await client.get(`${SALES_INVOICES}/${other.id}`).loginAs(owner)).assertStatus(200);
        const none = await db.from("customers").where("phone", "+989120001111").first();
        assert.isNull(none, "a read never creates a customer");
    });

    test("a picked customer fills a blank buyer; an unknown one is refused", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const stored = await guest("+989121234567", "سارا", "نوری");
        const doc = await createDraft(client, owner, { customer_id: Number(stored.id) });
        assert.equal(doc.customer_id, Number(stored.id));
        assert.equal(doc.buyer.first_name, "سارا");
        assert.equal(doc.buyer.phone, "+989121234567");

        const missing = await client
            .post(SALES_INVOICES)
            .loginAs(owner)
            .json({ client_ref: randomUUID(), kind: "invoice", customer_id: 999_999 });
        missing.assertStatus(422);
        assert.equal(errorOf(missing.body()).code, "E_SALES_INVOICE_CUSTOMER_NOT_FOUND");
    });

    test("a picked customer stays on later saves while the typed phone is unchanged", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const picked = await guest("+989121234567", "سارا", "نوری");
        await guest("+989125556677", "رضا", "کریمی");
        const doc = await createDraft(client, owner, {
            customer_id: Number(picked.id),
            buyer: { phone: "09125556677", first_name: "سارا" },
        });
        assert.equal(doc.customer_id, Number(picked.id));
        const before = await Customer.query().count("* as total");

        const save = await client
            .put(`${SALES_INVOICES}/${doc.id}`)
            .loginAs(owner)
            .json({ buyer: { phone: "09125556677", first_name: "سارا", last_name: "نوری" } });
        save.assertStatus(200);
        assert.equal(save.body().data.customer_id, Number(picked.id), "the member's pick is kept");
        const after = await Customer.query().count("* as total");
        assert.equal(Number(after[0]!.$extras.total), Number(before[0]!.$extras.total), "no guest is created");

        const changed = await client
            .put(`${SALES_INVOICES}/${doc.id}`)
            .loginAs(owner)
            .json({ buyer: { phone: "09127778899", first_name: "سارا" } });
        changed.assertStatus(200);
        assert.notEqual(changed.body().data.customer_id, Number(picked.id), "a changed phone resolves again");
    });

    test("customer-match answers who a phone belongs to, read only", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@invoices.test" });
        const stored = await guest("+989121234567", "سارا", "نوری");
        const match = await client.get(`${SALES_INVOICES}/customer-match`).qs({ phone: "۰۹۱۲۱۲۳۴۵۶۷" }).loginAs(owner);
        match.assertStatus(200);
        match.assertAgainstApiSpec();
        const found = dataOf<{ customer: { id: number; name: string; orders_count: number } }>(match.body()).customer;
        assert.equal(found.id, Number(stored.id));
        assert.equal(found.name, "سارا نوری");
        assert.equal(found.orders_count, 0);

        const none = await client.get(`${SALES_INVOICES}/customer-match`).qs({ phone: "09350000000" }).loginAs(owner);
        assert.isNull(none.body().data.customer);
        assert.isNull(await db.from("customers").where("phone", "+989350000000").first());

        const bad = await client.get(`${SALES_INVOICES}/customer-match`).qs({ phone: "123" }).loginAs(owner);
        bad.assertStatus(422);
        assert.equal(errorOf(bad.body()).code, "E_SALES_INVOICE_PHONE_INVALID");
    });
});
