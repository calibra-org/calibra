import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember } from "#tests/helpers/members";
import { dropStaffShops, ensureShop, joinShop, STAFF_SHOPS } from "#tests/helpers/staff";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const LOGIN = "/api/v1/staff/auth/login";
const PASSWORD = "Passw0rd1!";
const EMAIL = "team@staff-login.test";

test.group("staff auth / login", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        await dropStaffShops();
        await ensureShop(STAFF_SHOPS.a);
        await ensureShop(STAFF_SHOPS.b);
        return () => dropStaffShops();
    });

    test("a global login with no shop header returns the token and every membership", async ({ client, assert }) => {
        await createMember({ email: EMAIL, password: PASSWORD, role: "owner" });
        await joinShop(EMAIL, STAFF_SHOPS.a.id, "admin");
        await joinShop(EMAIL, STAFF_SHOPS.b.id, "staff");

        const res = await client
            .post(LOGIN)
            .header("X-Raayti-Tenant", "")
            .json({ email: EMAIL.toUpperCase(), password: PASSWORD });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.match(data.token.value, /^act_/);
        assert.equal(data.account.email, EMAIL);
        assert.deepEqual(
            data.memberships.map((m: { role: string; shop: { slug: string } }) => [m.shop.slug, m.role]),
            [
                [TEST_TENANT_SLUG, "owner"],
                [STAFF_SHOPS.a.slug, "admin"],
                [STAFF_SHOPS.b.slug, "staff"],
            ],
        );
        const stamped = await db.connection("postgres_admin").from("accounts").where("email", EMAIL).first();
        assert.isNotNull(stamped.last_login_at);
    });

    test("the token reaches the admin routes of every shop the account belongs to", async ({ client }) => {
        await createMember({ email: EMAIL, password: PASSWORD, role: "owner" });
        await joinShop(EMAIL, STAFF_SHOPS.a.id, "admin");
        const token = (await client.post(LOGIN).json({ email: EMAIL, password: PASSWORD })).body().data.token.value;

        for (const slug of [TEST_TENANT_SLUG, STAFF_SHOPS.a.slug]) {
            const res = await client.get("/api/v1/admin/membership").header("X-Raayti-Tenant", slug).bearerToken(token);
            res.assertStatus(200);
        }
    });

    test("an unknown email, a wrong password and a deactivated account answer the same 401", async ({ client, assert }) => {
        const member = await createMember({ email: EMAIL, password: PASSWORD });
        const unknown = await client.post(LOGIN).json({ email: "nobody@staff-login.test", password: PASSWORD });
        const wrong = await client.post(LOGIN).json({ email: EMAIL, password: "Wrong-pass-1" });
        await db
            .connection("postgres_admin")
            .from("accounts")
            .where("id", Number(member.accountId))
            .update({ deactivated_at: new Date() });
        const deactivated = await client.post(LOGIN).json({ email: EMAIL, password: PASSWORD });

        for (const res of [unknown, wrong, deactivated]) {
            res.assertStatus(401);
            assert.equal(res.body().errors[0].code, "E_INVALID_CREDENTIALS");
        }
        assert.deepEqual(unknown.body(), wrong.body());
        assert.deepEqual(wrong.body(), deactivated.body());
    });

    test("a shopper's credentials never sign in as staff", async ({ client }) => {
        await db.table("users").insert({
            tenant_id: TEST_TENANT_ID,
            role: "customer",
            email: "shopper@staff-login.test",
            password_hash: "not-a-hash",
            locale: "fa",
            created_at: new Date(),
            updated_at: new Date(),
        });
        const res = await client.post(LOGIN).json({ email: "shopper@staff-login.test", password: PASSWORD });
        res.assertStatus(401);
    });

    test("login is limited per IP and per email", async ({ client, assert }) => {
        await createMember({ email: EMAIL, password: PASSWORD });
        const statuses: number[] = [];
        for (let i = 0; i < 6; i += 1) {
            statuses.push((await client.post(LOGIN).json({ email: EMAIL, password: "Wrong-pass-1" })).status());
        }
        assert.deepEqual(statuses.slice(0, 5), [401, 401, 401, 401, 401]);
        assert.equal(statuses[5], 429);
    });

    test("a malformed body is a 422", async ({ client }) => {
        const res = await client.post(LOGIN).json({ email: "not-an-email" });
        res.assertStatus(422);
    });
});
