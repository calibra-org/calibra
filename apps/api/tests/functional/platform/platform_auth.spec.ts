import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import PlatformUser from "#models/platform_user";
import User from "#models/user";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, makeUser } from "#tests/helpers/members";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Control-plane (platform) auth + impersonation. Platform routes are global — no tenant context — and
 * authenticate against `platform_access_tokens` via the dedicated `platform` guard, so a shopper/shop
 * bearer token can never reach them. Happy paths assert against the platform OpenAPI surface.
 */
async function createOperator(email = "ops@raayti.dev", password = "Passw0rd1!"): Promise<PlatformUser> {
    return PlatformUser.create({ email, passwordHash: password, name: "Ops", role: "owner" });
}

/** The shop's owner membership, the target a support operator impersonates. */
async function createShopAdmin(): Promise<User> {
    return createMember({ tenantId: TEST_TENANT_ID, role: "owner", email: `admin-${Date.now()}@shop.test` });
}

test.group("Platform auth + impersonation", (group) => {
    group.each.setup(async () => {
        const conn = db.connection("postgres_admin");
        await conn.from("platform_users").delete();
        await conn.from("tenant_impersonation_events").delete();
        /**
         * Start from a clean user/customer slate regardless of sibling-spec residue. Several specs
         * hardcode fixture emails (e.g. `shopper@raayti.dev`) and create customers linked to admin
         * users; without a global per-test truncate, whichever spec ran first in the shard leaves
         * rows that collide here (`users_tenant_email_unique`) or block a delete
         * (`customers_user_id_foreign`). Truncating the phase-03 tables (CASCADE) is the same
         * isolation the tenant-scoped specs already use.
         */
        await truncatePhase03Tables();
    });

    test("login mints a pat_ token for a valid operator", async ({ client, assert }) => {
        await createOperator();
        const response = await client
            .post("/api/v1/platform/auth/login")
            .json({ email: "ops@raayti.dev", password: "Passw0rd1!" });
        response.assertStatus(200);
        response.assertAgainstApiSpec();
        const body = response.body();
        assert.match(body.data.token.value, /^pat_/);
        assert.equal(body.data.platform_user.email, "ops@raayti.dev");
    });

    test("login rejects a wrong password", async ({ client }) => {
        await createOperator();
        const response = await client.post("/api/v1/platform/auth/login").json({ email: "ops@raayti.dev", password: "wrong" });
        response.assertStatus(400);
    });

    test("impersonate rejects a request with no token (401)", async ({ client }) => {
        const response = await client.post(`/api/v1/platform/tenants/${TEST_TENANT_ID}/impersonate`).json({});
        response.assertStatus(401);
    });

    test("impersonate rejects a shopper bearer token (401)", async ({ client }) => {
        const shopper = await makeUser({
            email: "shopper@raayti.dev",
            passwordHash: "Passw0rd1!",
            role: "customer",
            locale: "fa",
        });
        const response = await client.post(`/api/v1/platform/tenants/${TEST_TENANT_ID}/impersonate`).loginAs(shopper).json({});
        response.assertStatus(401);
    });

    test("impersonate mints an account token pinned to the shop, audits, and /admin/membership reports impersonated_by", async ({
        client,
        assert,
    }) => {
        const operator = await createOperator();
        const admin = await createShopAdmin();
        const login = await client.post("/api/v1/platform/auth/login").json({ email: "ops@raayti.dev", password: "Passw0rd1!" });
        const pat = login.body().data.token.value as string;

        const impersonate = await client
            .post(`/api/v1/platform/tenants/${TEST_TENANT_ID}/impersonate`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ target_user_id: Number(admin.id), reason: "support" });
        impersonate.assertStatus(200);
        impersonate.assertAgainstApiSpec();
        const grant = impersonate.body().data;
        assert.match(grant.token.value, /^act_/);
        const shop = await db
            .connection("postgres_admin")
            .from("tenants")
            .where("id", TEST_TENANT_ID)
            .select("slug")
            .firstOrFail();
        assert.equal(grant.admin_url, `https://admin.raayti.test/${shop.slug}`);
        assert.equal(grant.impersonate_url, "https://admin.raayti.test/api/impersonate");

        const event = await db
            .connection("postgres_admin")
            .from("tenant_impersonation_events")
            .where("target_user_id", Number(admin.id))
            .whereNull("ended_at")
            .first();
        assert.isNotNull(event);
        assert.equal(Number(event.platform_user_id), Number(operator.id));

        const me = await client.get("/api/v1/admin/membership").header("Authorization", `Bearer ${grant.token.value}`);
        me.assertStatus(200);
        me.assertAgainstApiSpec();
        assert.equal(me.body().data.impersonated_by, Number(operator.id));
    });

    test("impersonation/stop ends the audit event and revokes the token", async ({ client, assert }) => {
        const admin = await createShopAdmin();
        await createOperator();
        const login = await client.post("/api/v1/platform/auth/login").json({ email: "ops@raayti.dev", password: "Passw0rd1!" });
        const pat = login.body().data.token.value as string;
        const impersonate = await client
            .post(`/api/v1/platform/tenants/${TEST_TENANT_ID}/impersonate`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ target_user_id: Number(admin.id), reason: "Support ticket" });
        const sessionToken = impersonate.body().data.token.value as string;

        const stop = await client.post("/api/v1/staff/auth/impersonation/stop").header("Authorization", `Bearer ${sessionToken}`);
        stop.assertStatus(200);
        stop.assertAgainstApiSpec();
        assert.isTrue(stop.body().data.ended);

        const event = await db
            .connection("postgres_admin")
            .from("tenant_impersonation_events")
            .where("target_user_id", Number(admin.id))
            .first();
        assert.isNotNull(event.ended_at);

        /** The revoked token can no longer authenticate. */
        const after = await client.get("/api/v1/admin/membership").header("Authorization", `Bearer ${sessionToken}`);
        after.assertStatus(401);
    });
});
