import { test } from "@japa/runner";

import AdminAuditLog from "#models/admin_audit_log";
import Customer from "#models/customer";
import User from "#models/user";
import { SETTINGS_GROUP_KEYS } from "#services/settings_groups";
import SettingsService from "#services/settings_service";
import { truncateAndCleanup } from "#tests/helpers/truncate";

async function createUser(role: "admin" | "customer"): Promise<User> {
    const user = await User.create({ email: `${role}-groups@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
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
        const admin = await createUser("admin");
        (await client.get("/api/v1/admin/settings/email").withGuard("api").loginAs(admin)).assertStatus(404);
        const general = await client.get("/api/v1/admin/settings/general").withGuard("api").loginAs(admin);
        general.assertStatus(200);
        general.assertAgainstApiSpec();
    });

    test("GET reports the consumers' defaults before anything is saved", async ({ client, assert }) => {
        const admin = await createUser("admin");
        const products = await client.get("/api/v1/admin/settings/products").withGuard("api").loginAs(admin);
        products.assertStatus(200);
        products.assertAgainstApiSpec();
        assert.deepEqual(products.body().data, { group: "products", values: { low_stock_threshold_default: 5 } });

        const tax = await client.get("/api/v1/admin/settings/tax").withGuard("api").loginAs(admin);
        tax.assertStatus(200);
        assert.isTrue(tax.body().data.values.prices_include_tax);

        const advanced = await client.get("/api/v1/admin/settings/advanced").withGuard("api").loginAs(admin);
        advanced.assertStatus(200);
        advanced.assertAgainstApiSpec();
        assert.notProperty(advanced.body().data.values, "sms_from_number");
    });

    test("PATCH writes to the storage group the app reads from", async ({ client, assert }) => {
        const admin = await createUser("admin");
        const response = await client
            .patch("/api/v1/admin/settings/advanced")
            .withGuard("api")
            .loginAs(admin)
            .json({
                values: {
                    checkout_return_url_success: "https://shop.example.com/thanks",
                    payment_callback_base_url: "https://api.example.com",
                },
            });
        response.assertStatus(200);
        response.assertAgainstApiSpec();

        const settings = new SettingsService();
        assert.equal(await settings.get("general", "checkout_return_url_success", ""), "https://shop.example.com/thanks");
        assert.equal(await settings.get("payments", "callback_base_url", ""), "https://api.example.com");

        const products = await client
            .patch("/api/v1/admin/settings/products")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { low_stock_threshold_default: 12 } });
        products.assertStatus(200);
        assert.equal(await settings.get("inventory", "low_stock_threshold_default", 0), 12);
    });

    test("PATCH with an emptied URL clears it back to the automatic default", async ({ client, assert }) => {
        const admin = await createUser("admin");
        const settings = new SettingsService();
        await client
            .patch("/api/v1/admin/settings/advanced")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { checkout_return_url_success: "https://shop.example.com/thanks" } });

        const cleared = await client
            .patch("/api/v1/admin/settings/advanced")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { checkout_return_url_success: "" } });
        cleared.assertStatus(200);
        cleared.assertAgainstApiSpec();
        assert.equal(cleared.body().data.values.checkout_return_url_success, "");
        assert.equal(await settings.get("general", "checkout_return_url_success", "x"), "");
    });

    test("PATCH validates values against the group schema", async ({ client }) => {
        const admin = await createUser("admin");
        const badUrl = await client
            .patch("/api/v1/admin/settings/advanced")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { checkout_return_url_failed: "javascript:alert(1)" } });
        badUrl.assertStatus(422);

        const negative = await client
            .patch("/api/v1/admin/settings/products")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { low_stock_threshold_default: -1 } });
        negative.assertStatus(422);
    });

    test("same-value PATCH writes no audit row", async ({ client, assert }) => {
        const admin = await createUser("admin");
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
        const admin = await createUser("admin");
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
