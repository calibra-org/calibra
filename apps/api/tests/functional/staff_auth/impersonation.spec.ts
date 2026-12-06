import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";
import { operatorToken } from "#tests/helpers/platform";
import { dropStaffShops, ensureShop, joinShop, STAFF_SHOPS } from "#tests/helpers/staff";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const admin = () => db.connection("postgres_admin");
const EMAIL = "owner@impersonation.test";

/**
 * Console impersonation on the account model (`docs/multi-workspace.md` §5.1): the operator gets an
 * account token pinned to one shop. It reaches that shop's admin only, is refused on the account's
 * own settings, and stopping deletes only that token.
 */
test.group("staff auth / console impersonation", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        await admin().from("tenant_impersonation_events").delete();
        await dropStaffShops();
        await ensureShop(STAFF_SHOPS.a);
        return async () => {
            await admin().from("tenant_impersonation_events").delete();
            await dropStaffShops();
        };
    });

    async function impersonate(client: Parameters<typeof operatorToken>[0]) {
        const ops = await operatorToken(client);
        const res = await client
            .post(`/api/v1/platform/tenants/${TEST_TENANT_ID}/impersonate`)
            .bearerToken(ops)
            .json({ reason: "support ticket 42" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        return res.body().data as { token: { value: string }; impersonate_url: string };
    }

    test("the pinned token reaches only the pinned shop and sees only it on /staff/me", async ({ client, assert }) => {
        await createMember({ email: EMAIL, role: "owner" });
        await joinShop(EMAIL, STAFF_SHOPS.a.id, "owner");
        const grant = await impersonate(client);
        assert.match(grant.token.value, /^act_/);
        assert.match(grant.impersonate_url, /\/api\/impersonate$/);

        const own = await client
            .get("/api/v1/admin/membership")
            .header("X-Raayti-Tenant", TEST_TENANT_SLUG)
            .bearerToken(grant.token.value);
        own.assertStatus(200);
        assert.isNumber(own.body().data.impersonated_by);
        (
            await client
                .get("/api/v1/admin/membership")
                .header("X-Raayti-Tenant", STAFF_SHOPS.a.slug)
                .bearerToken(grant.token.value)
        ).assertStatus(404);

        const me = await client.get("/api/v1/staff/me").bearerToken(grant.token.value);
        me.assertStatus(200);
        me.assertAgainstApiSpec();
        assert.deepEqual(
            me.body().data.memberships.map((m: { shop: { slug: string } }) => m.shop.slug),
            [TEST_TENANT_SLUG],
        );
        assert.equal(me.body().data.pending_invitations, 0);
        assert.isNumber(me.body().data.impersonated_by);
    });

    test("the pinned token is refused on the account's own settings", async ({ client, assert }) => {
        await createMember({ email: EMAIL, role: "owner" });
        const grant = await impersonate(client);
        const writes = [
            client.patch("/api/v1/staff/me").json({ display_name: "Ops was here" }),
            client
                .post("/api/v1/staff/me/password")
                .json({ current_password: "x", password: "Passw0rd2!", password_confirmation: "Passw0rd2!" }),
            client.post("/api/v1/staff/me/email").json({ email: "ops@evil.test", current_password: "x" }),
            client.post("/api/v1/staff/me/phone").json({ phone: "09120000000", current_password: "x" }),
            client.delete("/api/v1/staff/me/avatar"),
        ];
        for (const req of writes) {
            const res = await req.bearerToken(grant.token.value);
            res.assertStatus(403);
            assert.equal(res.body().errors[0].code, "E_IMPERSONATION_SCOPE");
        }
    });

    test("stop closes the event and deletes only the pinned token", async ({ client, assert }) => {
        const member = await createMember({ email: EMAIL, role: "owner" });
        const own = await staffBearer(member);
        const grant = await impersonate(client);

        const notPinned = await client.post("/api/v1/staff/auth/impersonation/stop").bearerToken(own);
        notPinned.assertStatus(403);
        assert.equal(notPinned.body().errors[0].code, "E_NOT_IMPERSONATING");

        const stop = await client.post("/api/v1/staff/auth/impersonation/stop").bearerToken(grant.token.value);
        stop.assertStatus(200);
        const open = await admin().from("tenant_impersonation_events").where("tenant_id", TEST_TENANT_ID).whereNull("ended_at");
        assert.lengthOf(open, 0);
        (await client.get("/api/v1/admin/membership").bearerToken(grant.token.value)).assertStatus(401);
        (await client.get("/api/v1/admin/membership").bearerToken(own)).assertStatus(200);
    });
});
