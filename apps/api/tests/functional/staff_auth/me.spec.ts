import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { invalidateAccountView } from "#services/accounts/account_profile_service";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";
import { operatorToken } from "#tests/helpers/platform";
import { dropStaffShops, ensureShop, joinShop, STAFF_SHOPS } from "#tests/helpers/staff";
import { TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const ME = "/api/v1/staff/me";
const EMAIL = "me@staff-me.test";
const admin = () => db.connection("postgres_admin");

/** `GET /api/v1/staff/me`: the account, the shop switcher and the shop cap (`docs/multi-workspace.md` §5.1). */
test.group("staff auth / me", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        await admin().from("invitations").delete();
        await dropStaffShops();
        await ensureShop(STAFF_SHOPS.a);
        await ensureShop(STAFF_SHOPS.b, "suspended");
        return async () => {
            await admin().from("invitations").delete();
            await dropStaffShops();
        };
    });

    test("lists every membership with its role and shop status, plus the cap meter", async ({ client, assert }) => {
        const member = await createMember({ email: EMAIL, role: "owner" });
        await joinShop(EMAIL, STAFF_SHOPS.a.id, "staff");
        await joinShop(EMAIL, STAFF_SHOPS.b.id, "admin");
        const res = await client
            .get(ME)
            .header("X-Raayti-Tenant", "")
            .bearerToken(await staffBearer(member));
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.account.email, EMAIL);
        assert.isNull(data.impersonated_by);
        assert.deepEqual(
            data.memberships.map((m: { role: string; shop: { slug: string; status: string } }) => [
                m.shop.slug,
                m.role,
                m.shop.status,
            ]),
            [
                [TEST_TENANT_SLUG, "owner", "active"],
                [STAFF_SHOPS.a.slug, "staff", "active"],
                [STAFF_SHOPS.b.slug, "admin", "suspended"],
            ],
        );
        assert.isNumber(data.shops.used);
        assert.isAbove(data.shops.max, 0);
        (await client.get(ME)).assertStatus(401);
    });

    test("pending invitations count only once the email is verified", async ({ client, assert }) => {
        const member = await createMember({ email: EMAIL });
        const now = DateTime.utc();
        await admin()
            .table("invitations")
            .insert({
                tenant_id: STAFF_SHOPS.a.id,
                email: EMAIL,
                role: "staff",
                token_hash: "f".repeat(64),
                invited_by_user_id: null,
                expires_at: now.plus({ days: 3 }).toJSDate(),
                created_at: now.toJSDate(),
                updated_at: now.toJSDate(),
            });
        const token = await staffBearer(member);
        assert.equal((await client.get(ME).bearerToken(token)).body().data.pending_invitations, 1);
        await admin().from("accounts").where("id", Number(member.accountId)).update({ email_verified_at: null });
        await invalidateAccountView([member.accountId]);
        assert.equal((await client.get(ME).bearerToken(token)).body().data.pending_invitations, 0);
    });

    test("the cached view follows a console member attach", async ({ client, assert }) => {
        const member = await createMember({ email: EMAIL });
        const token = await staffBearer(member);
        assert.lengthOf((await client.get(ME).bearerToken(token)).body().data.memberships, 1);
        const ops = await operatorToken(client);
        (
            await client
                .post(`/api/v1/platform/tenants/${STAFF_SHOPS.a.id}/members`)
                .bearerToken(ops)
                .json({ email: EMAIL, role: "owner", mode: "attach" })
        ).assertStatus(201);
        assert.lengthOf((await client.get(ME).bearerToken(token)).body().data.memberships, 2);
    });
});
