import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import User from "#models/user";
import { impersonationAbilities } from "#services/auth/impersonation";
import { switchToAppRoleConnection } from "#tests/helpers/app_role";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";
import { dropStaffShops, ensureShop, joinShop, STAFF_SHOPS } from "#tests/helpers/staff";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const MEMBERSHIP = "/api/v1/admin/membership";
const EMAIL = "guard@staff-guard.test";

/**
 * The `staff` guard (`docs/multi-workspace.md` §2.3, §2.5): one account token reaches every shop the
 * account belongs to, the membership is re-read on every request, and every "not your shop" case
 * answers the same bytes as an unknown shop.
 */
test.group("staff guard", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        await dropStaffShops();
        await ensureShop(STAFF_SHOPS.a);
        await ensureShop(STAFF_SHOPS.b);
        return () => dropStaffShops();
    });

    test("an unknown shop, a non-member, a removed member and a foreign pin answer byte-identical 404s", async ({
        client,
        assert,
    }) => {
        const member = await createMember({ email: EMAIL, role: "owner" });
        const inA = await joinShop(EMAIL, STAFF_SHOPS.a.id, "admin");
        const token = await staffBearer(member);
        const pinned = await staffBearer(member, impersonationAbilities(1, TEST_TENANT_ID));

        const unknown = await client.get(MEMBERSHIP).header("X-Raayti-Tenant", "no-such-shop").bearerToken(token);
        const nonMember = await client.get(MEMBERSHIP).header("X-Raayti-Tenant", STAFF_SHOPS.b.slug).bearerToken(token);
        await User.query({ client: db.connection("postgres_admin") })
            .where("id", String(inA.id))
            .update({ deleted_at: new Date() });
        const removed = await client.get(MEMBERSHIP).header("X-Raayti-Tenant", STAFF_SHOPS.a.slug).bearerToken(token);
        await User.query({ client: db.connection("postgres_admin") })
            .where("id", String(inA.id))
            .update({ deleted_at: null });
        const foreignPin = await client.get(MEMBERSHIP).header("X-Raayti-Tenant", STAFF_SHOPS.a.slug).bearerToken(pinned);

        for (const res of [unknown, nonMember, removed, foreignPin]) res.assertStatus(404);
        assert.equal(nonMember.text(), unknown.text());
        assert.equal(removed.text(), unknown.text());
        assert.equal(foreignPin.text(), unknown.text());
        assert.equal(unknown.body().errors[0].code, "E_TENANT_NOT_FOUND");

        const own = await client.get(MEMBERSHIP).header("X-Raayti-Tenant", TEST_TENANT_SLUG).bearerToken(pinned);
        own.assertStatus(200);
    });

    test("a role change applies on the very next request", async ({ client, assert }) => {
        const member = await createMember({ email: EMAIL, role: "owner" });
        const token = await staffBearer(member);
        const before = await client.get(MEMBERSHIP).bearerToken(token);
        assert.equal(before.body().data.membership.role, "owner");
        await User.query({ client: db.connection("postgres_admin") })
            .where("id", String(member.id))
            .update({ role: "staff" });
        const after = await client.get(MEMBERSHIP).bearerToken(token);
        assert.equal(after.body().data.membership.role, "staff");
        assert.equal(after.body().data.capabilities["billing.manage"].allowed, false);
    });

    test("a deactivated account, a shopper token, no token and a pin without a shop answer 401", async ({ client }) => {
        const member = await createMember({ email: EMAIL });
        const token = await staffBearer(member);
        const noShopPin = await staffBearer(member, ["impersonated_by:1"]);
        const shopper = await User.create({
            tenantId: TEST_TENANT_ID,
            role: "customer",
            email: "shopper@staff-guard.test",
            passwordHash: "Passw0rd1!",
            locale: "fa",
        } as Partial<User>);
        const oat = (await User.accessTokens.create(shopper)).value!.release();

        (await client.get(MEMBERSHIP)).assertStatus(401);
        (await client.get(MEMBERSHIP).bearerToken(oat)).assertStatus(401);
        (await client.get(MEMBERSHIP).bearerToken(noShopPin)).assertStatus(401);
        await db
            .connection("postgres_admin")
            .from("accounts")
            .where("id", Number(member.accountId))
            .update({ deactivated_at: new Date() });
        (await client.get(MEMBERSHIP).bearerToken(token)).assertStatus(401);
    });

    test("an account token never authenticates a shopper route, and the staff prefix cannot be walked into admin", async ({
        client,
    }) => {
        const member = await createMember({ email: EMAIL });
        const token = await staffBearer(member);
        (await client.get("/api/v1/auth/me").bearerToken(token)).assertStatus(401);
        for (const path of ["/api/v1/staff/../admin/membership", "/api/v1/staff/%2e%2e/admin/membership"]) {
            const res = await client.get(path).bearerToken(token);
            if (res.status() === 200) {
                /** A normalised path is fine only when it reached the guarded admin route WITH its tenant. */
                res.assertBodyContains({ data: { shop: { slug: TEST_TENANT_SLUG } } });
            } else {
                res.assertStatus(404);
            }
        }
    });

    test("the guard works under the production runtime role (raayti_app, no session GUC)", async ({ client, assert }) => {
        const member = await createMember({ email: EMAIL, role: "admin" });
        await joinShop(EMAIL, STAFF_SHOPS.a.id, "staff");
        const token = await staffBearer(member);
        const restore = await switchToAppRoleConnection();
        try {
            const test = await client.get(MEMBERSHIP).bearerToken(token);
            test.assertStatus(200);
            assert.equal(test.body().data.membership.role, "admin");
            const a = await client.get(MEMBERSHIP).header("X-Raayti-Tenant", STAFF_SHOPS.a.slug).bearerToken(token);
            a.assertStatus(200);
            assert.equal(a.body().data.membership.role, "staff");
            (await client.get(MEMBERSHIP).header("X-Raayti-Tenant", STAFF_SHOPS.b.slug).bearerToken(token)).assertStatus(404);
        } finally {
            await restore();
        }
    });
});
