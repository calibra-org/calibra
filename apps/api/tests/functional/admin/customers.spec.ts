import { test } from "@japa/runner";

import Customer from "#models/customer";
import CustomerAddress from "#models/customer_address";
import User from "#models/user";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { makeUser } from "#tests/helpers/members";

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
    });
    return user;
}

async function createPlainCustomer(email: string) {
    const user = await makeUser({
        email,
        passwordHash: "Passw0rd1!",
        role: "customer",
        locale: "fa",
    });
    const customer = await Customer.create({
        userId: user.id,
        firstName: "C",
        lastName: "U",
        countryDefault: "IR",
    });
    return { user, customer };
}

test.group("/api/v1/admin/customers", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("non-admin user gets 403", async ({ client }) => {
        const { user } = await createPlainCustomer("nope@raayti.dev");
        const response = await client.get("/api/v1/admin/customers").withGuard("api").loginAs(user);
        response.assertStatus(403);
    });

    test("admin can list and search customers", async ({ client, assert }) => {
        const admin = await createAdmin();
        await createPlainCustomer("alice@raayti.dev");
        await createPlainCustomer("bob@raayti.dev");

        const list = await client.get("/api/v1/admin/customers").withGuard("api").loginAs(admin);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        /** Default list excludes admins per Customer ≠ User: only the two plain customers come back. */
        assert.equal(list.body().data.length, 2);

        const search = await client.get("/api/v1/admin/customers").qs({ q: "alice" }).withGuard("api").loginAs(admin);
        search.assertStatus(200);
        search.assertAgainstApiSpec();
        const matched = search.body().data as Array<{ user: { email: string } | null }>;
        assert.isTrue(matched.some((row) => row.user?.email === "alice@raayti.dev"));
    });

    test("a postcode search matches only the customers whose own address has it", async ({ client, assert }) => {
        const admin = await createAdmin();
        const alice = await createPlainCustomer("alice@raayti.dev");
        const bob = await createPlainCustomer("bob@raayti.dev");
        const address = { kind: "shipping" as const, firstName: "C", lastName: "U", addressLine1: "خیابان", country: "IR" };
        await CustomerAddress.create({ ...address, customerId: alice.customer.id, city: "تهران", postcode: "1965843311" });
        await CustomerAddress.create({ ...address, customerId: bob.customer.id, city: "شیراز", postcode: "7134567890" });

        const search = await client.get("/api/v1/admin/customers").qs({ q: "19658" }).withGuard("api").loginAs(admin);
        search.assertStatus(200);
        search.assertAgainstApiSpec();
        const emails = (search.body().data as Array<{ user: { email: string } | null }>).map((row) => row.user?.email);
        assert.deepEqual(emails, ["alice@raayti.dev"]);
    });

    test("the detail lists every address (default first) and the tags with their ids", async ({ client, assert }) => {
        const admin = await createAdmin();
        const alice = await createPlainCustomer("alice@raayti.dev");
        const address = { kind: "shipping" as const, firstName: "C", lastName: "U", addressLine1: "خیابان", country: "IR" };
        await CustomerAddress.create({ ...address, customerId: alice.customer.id, city: "شیراز", isDefault: false });
        await CustomerAddress.create({ ...address, customerId: alice.customer.id, city: "تهران", isDefault: true });
        await client
            .post(`/api/v1/admin/customers/${alice.customer.id}/tags`)
            .withGuard("api")
            .loginAs(admin)
            .json({ tag: "VIP" });

        const show = await client.get(`/api/v1/admin/customers/${alice.customer.id}`).withGuard("api").loginAs(admin);
        show.assertStatus(200);
        show.assertAgainstApiSpec();
        const data = show.body().data as {
            addresses: Array<{ city: string; is_default: boolean }>;
            tag_items: Array<{ id: number; name: string }>;
            tags: string[];
        };
        assert.deepEqual(
            data.addresses.map((row) => [row.city, row.is_default]),
            [
                ["تهران", true],
                ["شیراز", false],
            ],
        );
        assert.lengthOf(data.tag_items, 1);
        assert.equal(data.tag_items[0].name, data.tags[0]);
        assert.isNumber(data.tag_items[0].id);

        const detach = await client
            .delete(`/api/v1/admin/customers/${alice.customer.id}/tags/${data.tag_items[0].id}`)
            .withGuard("api")
            .loginAs(admin);
        detach.assertStatus(204);
        const after = await client.get(`/api/v1/admin/customers/${alice.customer.id}`).withGuard("api").loginAs(admin);
        assert.deepEqual(after.body().data.tag_items, []);
    });

    test("the customers API never creates staff: a member role is 422", async ({ client, assert }) => {
        const admin = await createAdmin();
        for (const role of ["owner", "admin", "staff"]) {
            const response = await client
                .post("/api/v1/admin/customers")
                .withGuard("api")
                .loginAs(admin)
                .json({
                    email: `new-${role}@raayti.dev`,
                    password: "Passw0rd1!",
                    first_name: "New",
                    last_name: "Member",
                    role,
                    country_default: "IR",
                });
            response.assertStatus(422);
            assert.isNull(await User.findBy("email", `new-${role}@raayti.dev`));
        }
    });

    test("soft-delete cascades to users.deleted_at", async ({ client, assert }) => {
        const admin = await createAdmin();
        const { user, customer } = await createPlainCustomer("del@raayti.dev");

        const response = await client.delete(`/api/v1/admin/customers/${customer.id}`).withGuard("api").loginAs(admin);
        response.assertStatus(204);

        const refreshedUser = await User.find(user.id);
        const refreshedCustomer = await Customer.find(customer.id);
        assert.exists(refreshedUser?.deletedAt);
        assert.exists(refreshedCustomer?.deletedAt);
    });

    test("batch endpoint rolls back every change on failure", async ({ client, assert }) => {
        const admin = await createAdmin();
        const before = await Customer.query().count("id as total").firstOrFail();
        const beforeCount = Number((before.$extras as { total: string }).total);

        const response = await client
            .post("/api/v1/admin/customers/batch")
            .withGuard("api")
            .loginAs(admin)
            .json({
                create: [
                    { first_name: "OK", last_name: "Row" },
                    { first_name: "Bad", last_name: "Row", email: "x@y.dev" },
                ],
            });
        response.assertStatus(422);

        const after = await Customer.query().count("id as total").firstOrFail();
        const afterCount = Number((after.$extras as { total: string }).total);
        assert.equal(afterCount, beforeCount);
    });

    test("counts endpoint returns tab buckets + summary aggregates", async ({ client, assert }) => {
        const admin = await createAdmin();
        await createPlainCustomer("a@raayti.dev");
        await createPlainCustomer("b@raayti.dev");
        await Customer.create({ firstName: "Guest", lastName: "One", countryDefault: "IR" });

        const response = await client.get("/api/v1/admin/customers/counts").withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();

        const body = response.body() as {
            data: {
                all: number;
                account_holders: number;
                guest: number;
                trashed: number;
                summary: { pct_with_account: number };
            };
        };
        assert.equal(body.data.all, 4);
        assert.equal(body.data.account_holders, 3);
        assert.equal(body.data.guest, 1);
        assert.equal(body.data.trashed, 0);
        assert.isNumber(body.data.summary.pct_with_account);
    });

    test("stats endpoint returns lifetime metrics (zeros when no orders)", async ({ client, assert }) => {
        const admin = await createAdmin();
        const { customer } = await createPlainCustomer("stats@raayti.dev");

        const response = await client.get(`/api/v1/admin/customers/${customer.id}/stats`).withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as {
            data: {
                lifetime_order_count: number;
                lifetime_spend_minor: number;
                monthly_spend_series: unknown[];
                favorite_product_id: number | null;
            };
        };
        assert.equal(body.data.lifetime_order_count, 0);
        assert.equal(body.data.lifetime_spend_minor, 0);
        assert.deepEqual(body.data.monthly_spend_series, []);
        assert.equal(body.data.favorite_product_id, null);
    });

    test("list endpoint with include_stats=true returns lifetime fields populated", async ({ client, assert }) => {
        const admin = await createAdmin();
        await createPlainCustomer("s1@raayti.dev");
        await createPlainCustomer("s2@raayti.dev");

        const response = await client
            .get("/api/v1/admin/customers")
            .qs({ include_stats: true, limit: 5 })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as {
            data: Array<{ lifetime_order_count: number; lifetime_spend_minor: number; tags: string[] }>;
        };
        for (const row of body.data) {
            assert.isNumber(row.lifetime_order_count);
            assert.isNumber(row.lifetime_spend_minor);
            assert.isArray(row.tags);
        }
    });

    test("SECURITY: admin operators never surface in the customers list, regardless of tab", async ({ client, assert }) => {
        /**
         * Architectural guarantee: every row returned by `/admin/customers` must either be a
         * customer with `user.role === 'customer'` or a guest with `user_id === null`. An admin
         * with `role === 'admin'` who happens to ALSO have a customer row (the bulk-seeder pattern)
         * is still a customer-row, but the underlying USER is an admin — the test asserts the
         * list does not include the admin's row.
         */
        const admin = await createAdmin();
        await createPlainCustomer("regular@raayti.dev");

        const tabs = ["any", "account", "guest", "new"] as const;
        for (const tab of tabs) {
            const response = await client.get("/api/v1/admin/customers").qs({ tab, limit: 100 }).withGuard("api").loginAs(admin);
            response.assertStatus(200);
            const body = response.body() as { data: Array<{ user: { role?: string } | null }> };
            for (const row of body.data) {
                if (row.user !== null) {
                    assert.notEqual(row.user.role, "admin", `admin user leaked into tab=${tab} — Customer ≠ User rule violated`);
                }
            }
        }
    });

    test("admin role users do NOT appear in tab=guest", async ({ client, assert }) => {
        const admin = await createAdmin();
        await Customer.create({ firstName: "Guest", lastName: "Walker", countryDefault: "IR" });

        const response = await client
            .get("/api/v1/admin/customers")
            .qs({ tab: "guest", limit: 100 })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: Array<{ user: unknown | null }> };
        for (const row of body.data) {
            assert.isNull(row.user);
        }
    });

    test("tab=big narrows the list to customers above the 90th percentile of paid spend", async ({ client, assert }) => {
        /**
         * Without any orders the whole base lands at the 0 spend percentile, so the bucket is
         * empty. Proves the filter actually runs (not a no-op that returns everything). Full
         * revenue-tier seeding lives in the bulk seeder; this is the lightweight invariant.
         */
        const admin = await createAdmin();
        await createPlainCustomer("noorders@raayti.dev");

        const response = await client
            .get("/api/v1/admin/customers")
            .qs({ tab: "big", limit: 100 })
            .withGuard("api")
            .loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body() as { data: unknown[] };
        assert.equal(body.data.length, 0, "no customers have orders → big-spenders bucket is empty");
    });

    test("list endpoint accepts tab=trashed and returns soft-deleted rows only", async ({ client, assert }) => {
        const admin = await createAdmin();
        const { customer } = await createPlainCustomer("trash@raayti.dev");
        const del = await client.delete(`/api/v1/admin/customers/${customer.id}`).withGuard("api").loginAs(admin);
        del.assertStatus(204);

        const visible = await client.get("/api/v1/admin/customers").qs({ limit: 100 }).withGuard("api").loginAs(admin);
        visible.assertStatus(200);
        const visibleEmails = (visible.body() as { data: Array<{ user: { email: string } | null }> }).data.map(
            (r) => r.user?.email,
        );
        assert.notInclude(visibleEmails, "trash@raayti.dev");

        const trashed = await client
            .get("/api/v1/admin/customers")
            .qs({ tab: "trashed", limit: 100 })
            .withGuard("api")
            .loginAs(admin);
        trashed.assertStatus(200);
        trashed.assertAgainstApiSpec();
        const trashedEmails = (trashed.body() as { data: Array<{ user: { email: string } | null }> }).data.map(
            (r) => r.user?.email,
        );
        assert.include(trashedEmails, "trash@raayti.dev");
    });

    test("restore endpoint clears deleted_at on customer + user", async ({ client, assert }) => {
        const admin = await createAdmin();
        const { user, customer } = await createPlainCustomer("restorable@raayti.dev");
        await client.delete(`/api/v1/admin/customers/${customer.id}`).withGuard("api").loginAs(admin);

        const restore = await client.post(`/api/v1/admin/customers/${customer.id}/restore`).withGuard("api").loginAs(admin);
        restore.assertStatus(200);
        restore.assertAgainstApiSpec();

        const fresh = await Customer.find(customer.id);
        const freshUser = await User.find(user.id);
        assert.isNull(fresh?.deletedAt);
        assert.isNull(freshUser?.deletedAt);
    });
});
