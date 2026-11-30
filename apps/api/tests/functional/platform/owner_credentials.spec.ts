import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * Owner hand-off (C8): provisioning returns a random one-time password (never the old shared
 * default), invite tokens are hashed + single-use with a 7-day TTL, and a credentials reset revokes
 * the owner's existing sessions.
 */
async function ownerLogin(client: import("@japa/api-client").ApiClient, slug: string, email: string, password: string) {
    return client.post("/api/v1/auth/login").header("X-Calibra-Tenant", slug).json({ email, password });
}

test.group("Platform owner credentials", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("provisioning returns a one-time password that logs in, and the old default does not", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const creds = shop.owner_credentials;
        assert.equal(creds.login, `${slug}@owner.test`);
        assert.isString(creds.temporary_password);
        assert.isAtLeast(creds.temporary_password.length, 20);
        assert.notEqual(creds.temporary_password, "ChangeMe123!");
        assert.match(creds.admin_url, new RegExp(slug));
        assert.isFalse(creds.invite_sent);

        const ok = await ownerLogin(client, slug, creds.login, creds.temporary_password);
        ok.assertStatus(200);

        const legacy = await ownerLogin(client, slug, creds.login, "ChangeMe123!");
        assert.oneOf(legacy.status(), [401, 422, 400]);
    });

    test("the provisioned owner is the shop owner: holds design_storefront and may grant it", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const owner = await admin().from("users").where("tenant_id", shop.id).where("role", "admin").firstOrFail();
        assert.isTrue(owner.is_shop_owner);

        const login = await ownerLogin(client, slug, shop.owner_credentials.login, shop.owner_credentials.temporary_password);
        login.assertStatus(200);
        const bearer = (login.body() as { token: { value: string } }).token.value;
        const me = await client
            .get("/api/v1/auth/me")
            .header("X-Calibra-Tenant", slug)
            .header("Authorization", `Bearer ${bearer}`);
        me.assertStatus(200);
        const access = me.body() as { is_shop_owner: boolean; permissions: string[] };
        assert.isTrue(access.is_shop_owner);
        assert.include(access.permissions, "design_storefront");
    });

    test("two provisions get different passwords", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const a = await provisionShop(client, pat, uid(), { send_invite: false });
        const b = await provisionShop(client, pat, uid(), { send_invite: false });
        assert.notEqual(a.owner_credentials.temporary_password, b.owner_credentials.temporary_password);
    });

    test("invite rejects an anonymous request (401)", async ({ client }) => {
        const res = await client.post("/api/v1/platform/tenants/1/owner/invite");
        res.assertStatus(401);
    });

    test("invite issues a hashed 7-day invite token and revokes the previous one", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });

        const first = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owner/invite`)
            .header("Authorization", `Bearer ${pat}`);
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        const ttlDays = DateTime.fromISO(first.body().data.expires_at).diffNow("days").days;
        assert.closeTo(ttlDays, 7, 0.01);

        const second = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owner/invite`)
            .header("Authorization", `Bearer ${pat}`);
        second.assertStatus(200);

        const owner = await admin().from("users").where("tenant_id", shop.id).where("role", "admin").first();
        const rows = await admin().from("password_reset_tokens").where("user_id", owner.id).orderBy("id", "asc");
        assert.lengthOf(rows, 2);
        assert.isTrue(rows.every((r) => r.purpose === "invite" && /^[0-9a-f]{64}$/.test(r.token_hash)));
        assert.isNotNull(rows[0].used_at);
        assert.isNull(rows[1].used_at);
    });

    test("invite is rate limited to 3 per hour (409 E_BUSY)", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        for (let i = 0; i < 3; i += 1) {
            const ok = await client
                .post(`/api/v1/platform/tenants/${shop.id}/owner/invite`)
                .header("Authorization", `Bearer ${pat}`);
            ok.assertStatus(200);
        }
        const busy = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owner/invite`)
            .header("Authorization", `Bearer ${pat}`);
        busy.assertStatus(409);
        assert.equal(busy.body().errors[0].code, "E_BUSY");
    });

    test("invite needs an owner email (422 E_NO_OWNER_EMAIL)", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const res = await client
            .post("/api/v1/platform/tenants")
            .header("Authorization", `Bearer ${pat}`)
            .json({ slug, name: "Phone only", plan_key: "starter", currency_code: "IRR", owner_phone: "+989121112233" });
        res.assertStatus(201);
        assert.equal(res.body().data.owner_credentials.login, "+989121112233");

        const invite = await client
            .post(`/api/v1/platform/tenants/${res.body().data.id}/owner/invite`)
            .header("Authorization", `Bearer ${pat}`);
        invite.assertStatus(422);
        assert.equal(invite.body().errors[0].code, "E_NO_OWNER_EMAIL");
    });

    test("invite 404s for an unknown tenant", async ({ client }) => {
        const pat = await operatorToken(client);
        const res = await client.post("/api/v1/platform/tenants/99999999/owner/invite").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(404);
    });

    test("an invite token sets the owner password via the reset endpoint, once", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const plain = "a1".repeat(32);
        const { createHash } = await import("node:crypto");
        const owner = await admin().from("users").where("tenant_id", shop.id).first();
        await admin()
            .table("password_reset_tokens")
            .insert({
                user_id: owner.id,
                token_hash: createHash("sha256").update(plain).digest("hex"),
                purpose: "invite",
                expires_at: DateTime.utc().plus({ days: 7 }).toSQL(),
            });

        const reset = await client
            .post("/api/v1/auth/password/reset")
            .header("X-Calibra-Tenant", slug)
            .json({ token: plain, password: "BrandNew-Passw0rd!", password_confirmation: "BrandNew-Passw0rd!" });
        reset.assertStatus(200);
        const login = await ownerLogin(client, slug, `${slug}@owner.test`, "BrandNew-Passw0rd!");
        login.assertStatus(200);

        const again = await client
            .post("/api/v1/auth/password/reset")
            .header("X-Calibra-Tenant", slug)
            .json({ token: plain, password: "Another-Passw0rd!", password_confirmation: "Another-Passw0rd!" });
        assert.equal(again.status(), 422);
    });

    test("reset-credentials requires a reason (422)", async ({ client }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owner/reset-credentials`)
            .header("Authorization", `Bearer ${pat}`)
            .json({});
        res.assertStatus(422);
    });

    test("reset-credentials rotates the password and revokes existing sessions", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const original = shop.owner_credentials.temporary_password as string;

        const login = await ownerLogin(client, slug, `${slug}@owner.test`, original);
        login.assertStatus(200);
        const oldToken = login.body().token.value as string;

        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owner/reset-credentials`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ reason: "Owner locked out" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const next = res.body().data.temporary_password as string;
        assert.notEqual(next, original);

        const me = await client
            .get("/api/v1/auth/me")
            .header("X-Calibra-Tenant", slug)
            .header("Authorization", `Bearer ${oldToken}`);
        me.assertStatus(401);

        const stale = await ownerLogin(client, slug, `${slug}@owner.test`, original);
        assert.notEqual(stale.status(), 200);
        const fresh = await ownerLogin(client, slug, `${slug}@owner.test`, next);
        fresh.assertStatus(200);
    });
});
