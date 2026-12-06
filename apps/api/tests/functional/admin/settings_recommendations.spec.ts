import { test } from "@japa/runner";

import Customer from "#models/customer";
import type User from "#models/user";
import { CacheInvalidation } from "#services/cache_invalidation";
import { isPersonalizationActive, setRolloutPercent } from "#services/recs/rollout";
import { readRecommendationsSettings } from "#services/recs/settings";
import SettingsService from "#services/settings_service";
import { makeUser } from "#tests/helpers/members";
import { clearRecsFixtures, inTenant } from "#tests/helpers/recs";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";
import { truncateAndCleanup } from "#tests/helpers/truncate";

async function createUser(role: "owner" | "customer"): Promise<User> {
    const user = await makeUser({ email: `${role}-recs@raayti.dev`, passwordHash: "Passw0rd1!", role, locale: "fa" });
    await Customer.create({ userId: user.id, firstName: "S", lastName: "R", countryDefault: "IR" });
    return user;
}

test.group("/api/v1/admin/settings/recommendations (D-Q3)", (group) => {
    group.each.setup(async () => {
        const cleanup = await truncateAndCleanup();
        await new SettingsService().clearCache();
        await clearRecsFixtures();
        return cleanup;
    });

    test("unauthenticated → 401, a shopper → 403", async ({ client }) => {
        (await client.get("/api/v1/admin/settings/recommendations")).assertStatus(401);
        const customer = await createUser("customer");
        (await client.get("/api/v1/admin/settings/recommendations").withGuard("api").loginAs(customer)).assertStatus(403);
    });

    test("personalization is on by default", async ({ client, assert }) => {
        const admin = await createUser("owner");
        const response = await client.get("/api/v1/admin/settings/recommendations").withGuard("api").loginAs(admin);
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.deepEqual(response.body().data, { group: "recommendations", values: { personalization: true } });
    });

    test("the owner switches it off: personal mode stops even inside the rollout", async ({ client, assert }) => {
        const admin = await createUser("owner");
        await setRolloutPercent(100);
        assert.isTrue(await inTenant(TEST_TENANT_ID, () => isPersonalizationActive()));

        const response = await client
            .patch("/api/v1/admin/settings/recommendations")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { personalization: false } });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        assert.isFalse(response.body().data.values.personalization);

        assert.deepEqual(await inTenant(TEST_TENANT_ID, () => readRecommendationsSettings()), { personalization: false });
        assert.isFalse(await inTenant(TEST_TENANT_ID, () => isPersonalizationActive()));
    });

    test("the public tenant profile carries recs_active, busted by the switch and by the rollout", async ({ client, assert }) => {
        const admin = await createUser("owner");
        await setRolloutPercent(100);
        const profile = async () => {
            const response = await client.get("/api/v1/storefront/tenant").header("X-Raayti-Tenant", String(TEST_TENANT_ID));
            response.assertStatus(200);
            response.assertAgainstApiSpec();
            return response.body().data.recs_active as boolean;
        };
        assert.isTrue(await profile(), "cold: live");
        assert.isTrue(await profile(), "warm: cached");

        await client
            .patch("/api/v1/admin/settings/recommendations")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { personalization: false } })
            .then((response) => response.assertStatus(200));
        assert.isFalse(await profile(), "the owner's switch busts the cached profile");

        await client
            .patch("/api/v1/admin/settings/recommendations")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { personalization: true } });
        assert.isTrue(await profile());

        await setRolloutPercent(0);
        await CacheInvalidation.recsActivationChanged(TEST_TENANT_ID);
        assert.isFalse(await profile(), "a rollout change that moves the shop busts it too");
    });

    test("a non-boolean value is a 422", async ({ client }) => {
        const admin = await createUser("owner");
        const response = await client
            .patch("/api/v1/admin/settings/recommendations")
            .withGuard("api")
            .loginAs(admin)
            .json({ values: { personalization: "maybe" } });
        response.assertStatus(422);
    });
});
