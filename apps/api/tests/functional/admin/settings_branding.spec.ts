import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import FoundationSeeder from "#database/seed_modules/dev/foundation_seeder";
import Customer from "#models/customer";
import SettingsService from "#services/settings_service";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { makeUser } from "#tests/helpers/members";

async function createAdmin() {
    const user = await makeUser({ email: "admin@raayti.dev", passwordHash: "Passw0rd1!", role: "owner", locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "Admin", lastName: "User", countryDefault: "IR", status: "active" });
    return user;
}

async function createCustomer() {
    return makeUser({ email: "shopper@raayti.dev", passwordHash: "Passw0rd1!", role: "customer", locale: "fa" });
}

const URL = "/api/v1/admin/settings/branding";

test.group("/api/v1/admin/settings/branding", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        const client = db.connection();
        await new FoundationSeeder(client).run();
        await new SettingsService().clearCache();
    });

    test("admin GET requires authentication", async ({ client }) => {
        const res = await client.get(URL);
        res.assertStatus(401);
    });

    test("admin GET is forbidden for non-admins", async ({ client }) => {
        const user = await createCustomer();
        const res = await client.get(URL).withGuard("api").loginAs(user);
        res.assertStatus(403);
    });

    test("admin GET returns branding with OKLCH palette defaults", async ({ client, assert }) => {
        const admin = await createAdmin();
        const res = await client.get(URL).withGuard("api").loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body() as {
            data: {
                font: string;
                logo: unknown;
                favicon: unknown;
                palette: { accent: string; background: string };
                options: { fonts: { value: string }[] };
            };
        };
        assert.equal(body.data.font, "vazirmatn");
        assert.isNull(body.data.logo);
        assert.isNull(body.data.favicon);
        assert.match(body.data.palette.accent, /^oklch\(/);
        assert.isAbove(body.data.options.fonts.length, 0);
    });
});
