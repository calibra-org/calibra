import { test } from "@japa/runner";

import AdminAuditLog from "#models/admin_audit_log";
import Customer from "#models/customer";
import type User from "#models/user";
import { RETURNS_SETTINGS_GROUP } from "#services/return_policy";
import { SETTINGS_GROUP_KEYS } from "#services/settings_groups";
import SettingsService from "#services/settings_service";
import { makeUser } from "#tests/helpers/members";
import { truncateAndCleanup } from "#tests/helpers/truncate";

async function createUser(role: "owner" | "customer"): Promise<User> {
    const user = await makeUser({ email: `${role}-groups@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "S", lastName: "G", countryDefault: "IR" });
    return user;
}

test.group("/api/v1/admin/settings/:group", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await new SettingsService().clearCache();
        return cleanup;
    });

    test("unauthenticated → 401, non-admin → 403", async ({ client }) => {
        (await client.get("/api/v1/admin/settings/products")).assertStatus(401);
        const customer = await createUser("customer");
        const response = await client.get("/api/v1/admin/settings/products").withGuard("api").loginAs(customer);
        response.assertStatus(403);
    });

    test("unknown groups 404 and the bespoke groups keep their own routes", async ({ client }) => {
        const admin = await createUser("owner");
        (await client.get("/api/v1/admin/settings/email").withGuard("api").loginAs(admin)).assertStatus(404);
        const general = await client.get("/api/v1/admin/settings/general").withGuard("api").loginAs(admin);
        general.assertStatus(200);
        general.assertAgainstApiSpec();
    });

    test("GET reports the consumers' defaults before anything is saved", async ({ client, assert }) => {
        const admin = await createUser("owner");
        const products = await client.get("/api/v1/admin/settings/products").withGuard("api").loginAs(admin);
        products.assertStatus(200);
        products.assertAgainstApiSpec();
        assert.deepEqual(products.body().data, { group: "products", values: { low_stock_threshold_default: 5 } });

        const tax = await client.get("/api/v1/admin/settings/tax").withGuard("api").loginAs(admin);
        tax.assertStatus(200);
        assert.isTrue(tax.body().data.values.prices_include_tax);
    });

    test("PATCH writes to the storage group the app reads from", async ({ client, assert }) => {
        const admin = await createUser("owner");
        const response = await client
            .patch("/api/v1/admin/settings/returns")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { enabled: false, window_days: 10 } });
        response.assertStatus(200);
        response.assertAgainstApiSpec();

        const settings = new SettingsService();
        assert.equal(await settings.get(RETURNS_SETTINGS_GROUP, "window_days", 0), 10);
        assert.isFalse(await settings.get(RETURNS_SETTINGS_GROUP, "enabled", true));

        const products = await client
            .patch("/api/v1/admin/settings/products")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { low_stock_threshold_default: 12 } });
        products.assertStatus(200);
        assert.equal(await settings.get("inventory", "low_stock_threshold_default", 0), 12);
    });

    test("payment return and callback URLs are platform-managed: owners can neither read nor set them", async ({
        client,
        assert,
    }) => {
        const admin = await createUser("owner");
        (await client.get("/api/v1/admin/settings/advanced").withGuard("api").loginAs(admin)).assertStatus(404);
        (
            await client
                .patch("/api/v1/admin/settings/advanced")
                .withGuard("api")
                .loginAs(admin)
                .json({ values: { checkout_return_url_success: "https://evil.example.com" } })
        ).assertStatus(404);
        const settings = new SettingsService();
        assert.equal(await settings.get("general", "checkout_return_url_success", ""), "");
    });

    test("PATCH validates values against the group schema", async ({ client }) => {
        const admin = await createUser("owner");
        const tooLong = await client
            .patch("/api/v1/admin/settings/returns")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { window_days: 9999 } });
        tooLong.assertStatus(422);

        const negative = await client
            .patch("/api/v1/admin/settings/products")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { low_stock_threshold_default: -1 } });
        negative.assertStatus(422);
    });

    test("same-value PATCH writes no audit row", async ({ client, assert }) => {
        const admin = await createUser("owner");
        const first = await client
            .patch("/api/v1/admin/settings/tax")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { prices_include_tax: false } });
        first.assertStatus(200);
        assert.isFalse(first.body().data.values.prices_include_tax);
        const afterFirst = await AdminAuditLog.query().where("action", "settings.tax.patch");
        assert.lengthOf(afterFirst, 1);

        const again = await client
            .patch("/api/v1/admin/settings/tax")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { prices_include_tax: false } });
        again.assertStatus(200);
        again.assertAgainstApiSpec();
        const afterSecond = await AdminAuditLog.query().where("action", "settings.tax.patch");
        assert.lengthOf(afterSecond, 1);
    });

    test("every registry group is routable, returns included", async ({ client, assert }) => {
        const admin = await createUser("owner");
        for (const key of SETTINGS_GROUP_KEYS) {
            const response = await client.get(`/api/v1/admin/settings/${key}`).withGuard("api").loginAs(admin);
            response.assertStatus(200);
            response.assertAgainstApiSpec();
        }
        const patched = await client
            .patch("/api/v1/admin/settings/returns")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { window_days: 14 } });
        patched.assertStatus(200);
        patched.assertAgainstApiSpec();
        assert.equal(patched.body().data.values.window_days, 14);
    });
});
