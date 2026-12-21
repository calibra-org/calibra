import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { randomUUID } from "node:crypto";

import Customer from "#models/customer";
import CustomerNote from "#models/customer_note";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { makeUser } from "#tests/helpers/members";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

async function createAdmin() {
    const user = await makeUser({
        email: "admin@raayti.dev",
        passwordHash: "Passw0rd1!",
        role: "owner",
        locale: "fa",
    });
    await Customer.create({
        userId: user.id,
        firstName: "Admin",
        lastName: "User",
        countryDefault: "IR",
        status: "active",
    });
    return user;
}

test.group("/api/v1/admin/customers actions", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("convert-to-account links a guest to a fresh user", async ({ client, assert }) => {
        const admin = await createAdmin();
        const guest = await Customer.create({
            firstName: "Guest",
            lastName: "X",
            countryDefault: "IR",
            status: "active",
        });

        const response = await client
            .post(`/api/v1/admin/customers/${guest.id}/convert-to-account`)
            .loginAs(admin)
            .json({ email: "new-account@raayti.dev", password: "Passw0rd1!" });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: { user_id: string | null; user: { email: string } } };
        assert.equal(body.data.user.email, "new-account@raayti.dev");
        assert.isNotNull(body.data.user_id);

        const refreshed = await Customer.find(guest.id);
        assert.isNotNull(refreshed?.userId);
    });

    test("convert-to-account 409 when customer already has an account", async ({ client }) => {
        const admin = await createAdmin();
        const existingUser = await makeUser({
            email: "has-account@raayti.dev",
            passwordHash: "Passw0rd1!",
            role: "customer",
            locale: "fa",
        });
        const customer = await Customer.create({
            userId: existingUser.id,
            firstName: "Has",
            lastName: "Account",
            countryDefault: "IR",
            status: "active",
        });

        const response = await client
            .post(`/api/v1/admin/customers/${customer.id}/convert-to-account`)
            .loginAs(admin)
            .json({ email: "new@raayti.dev", password: "Passw0rd1!" });
        response.assertStatus(409);
    });

    test("send-password-reset 400 for guest customer", async ({ client }) => {
        const admin = await createAdmin();
        const guest = await Customer.create({
            firstName: "G",
            lastName: "G",
            countryDefault: "IR",
            status: "active",
        });
        const response = await client.post(`/api/v1/admin/customers/${guest.id}/send-password-reset`).loginAs(admin);
        response.assertStatus(400);
    });

    test("merge reassigns orders + notes and soft-deletes duplicate", async ({ client, assert }) => {
        const admin = await createAdmin();
        const primary = await Customer.create({
            firstName: "Primary",
            lastName: "P",
            countryDefault: "IR",
            status: "active",
        });
        const dup = await Customer.create({
            firstName: "Dup",
            lastName: "D",
            countryDefault: "IR",
            status: "active",
        });
        await CustomerNote.create({ customerId: Number(dup.id), body: "merge me", authorUserId: Number(admin.id) });

        const response = await client
            .post("/api/v1/admin/customers/merge")
            .loginAs(admin)
            .json({ primary_id: Number(primary.id), duplicate_ids: [Number(dup.id)] });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: { merged_count: number } };
        assert.equal(body.data.merged_count, 1);

        const dupAfter = await Customer.find(dup.id);
        assert.isNotNull(dupAfter?.deletedAt);
        const noteAfter = await CustomerNote.query().where("customer_id", Number(primary.id));
        assert.equal(noteAfter.length, 1);
        assert.equal(noteAfter[0].body, "merge me");
    });

    test("merge moves the duplicate's sales documents to the primary", async ({ client, assert }) => {
        const admin = await createAdmin();
        const primary = await Customer.create({ firstName: "Primary", lastName: "P", countryDefault: "IR", status: "active" });
        const dup = await Customer.create({ firstName: "Dup", lastName: "D", countryDefault: "IR", status: "active" });
        const [document] = await db
            .table("sales_invoices")
            .insert({
                tenant_id: TEST_TENANT_ID,
                kind: "invoice",
                client_ref: randomUUID(),
                customer_id: Number(dup.id),
                currency_display: "IRT",
                tax_enabled: true,
                prices_include_tax: true,
                validity_hours: 48,
                reminder_enabled: true,
            })
            .returning("id");

        const response = await client
            .post("/api/v1/admin/customers/merge")
            .loginAs(admin)
            .json({ primary_id: Number(primary.id), duplicate_ids: [Number(dup.id)] });
        response.assertStatus(200);

        const after = await db.from("sales_invoices").where("id", Number(document.id)).first();
        assert.equal(Number(after.customer_id), Number(primary.id));
    });

    test("timeline merges note + status sources", async ({ client, assert }) => {
        const admin = await createAdmin();
        const customer = await Customer.create({
            firstName: "Time",
            lastName: "Line",
            countryDefault: "IR",
            status: "active",
        });
        await client.post(`/api/v1/admin/customers/${customer.id}/notes`).loginAs(admin).json({ body: "noted" });
        await client.patch(`/api/v1/admin/customers/${customer.id}/status`).loginAs(admin).json({ status: "suspended" });

        const response = await client.get(`/api/v1/admin/customers/${customer.id}/timeline`).loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: Array<{ kind: string }> };
        const kinds = body.data.map((r) => r.kind).sort();
        assert.deepEqual(kinds, ["note", "status"]);
    });
});
