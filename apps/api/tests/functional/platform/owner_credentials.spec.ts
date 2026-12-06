import hash from "@adonisjs/core/services/hash";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import User from "#models/user";
import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * Owner hand-off (C8): provisioning returns a random one-time password (never the old shared
 * default) for the owner's new **account**, invite tokens are hashed, account-keyed and single-use
 * with a 7-day TTL, and a credentials reset rotates the account password and signs it out
 * everywhere. Signing in with these credentials is the staff login's job (P2-auth / P4-admin).
 */
async function ownerAccount(tenantId: number) {
    const owner = await admin().from("users").where("tenant_id", tenantId).where("role", "owner").firstOrFail();
    return admin().from("accounts").where("id", owner.account_id).firstOrFail();
}

test.group("Platform owner credentials", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("provisioning returns a one-time password for the owner's new account", async ({ client, assert }) => {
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

        const account = await ownerAccount(shop.id);
        assert.equal(account.email, `${slug}@owner.test`);
        assert.isTrue(await hash.verify(account.password_hash, creds.temporary_password));
        assert.isFalse(await hash.verify(account.password_hash, "ChangeMe123!"));
    });

    test("the provisioned owner is an owner membership with no credentials on the row", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const owner = await admin().from("users").where("tenant_id", shop.id).where("role", "owner").firstOrFail();
        assert.isNotNull(owner.account_id);
        assert.isNull(owner.email);
        assert.isNull(owner.password_hash);
        const tenant = await admin().from("tenants").where("id", shop.id).firstOrFail();
        assert.isNull(tenant.created_by_account_id, "only a self-serve signup stamps the creator");
    });

    test("provisioning for a verified account attaches it: no credentials, no invite", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const first = await provisionShop(client, pat, uid(), { send_invite: false });
        const account = await ownerAccount(first.id);
        await admin().from("accounts").where("id", account.id).update({ email_verified_at: DateTime.utc().toSQL() });

        const second = await provisionShop(client, pat, uid(), { owner_email: account.email });
        assert.isNull(second.owner_credentials);
        assert.equal(Number((await ownerAccount(second.id)).id), Number(account.id));
        assert.lengthOf(await admin().from("password_reset_tokens").where("account_id", account.id), 0);
    });

    test("provisioning for an unverified account's email is 409 E_ACCOUNT_UNVERIFIED", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const first = await provisionShop(client, pat, uid(), { send_invite: false });
        const account = await ownerAccount(first.id);
        const slug = uid();
        const res = await client
            .post("/api/v1/platform/tenants")
            .header("Authorization", `Bearer ${pat}`)
            .json({ slug, name: "Second", plan_key: "starter", currency_code: "IRR", owner_email: account.email });
        res.assertStatus(409);
        assert.equal(res.body().errors[0].code, "E_ACCOUNT_UNVERIFIED");
        assert.isNull(await admin().from("tenants").where("slug", slug).first());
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

        const account = await ownerAccount(shop.id);
        const rows = await admin().from("password_reset_tokens").where("account_id", account.id).orderBy("id", "asc");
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
        assert.equal((await ownerAccount(res.body().data.id)).phone, "09121112233");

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

    test("reset-credentials requires a reason (422)", async ({ client }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owner/reset-credentials`)
            .header("Authorization", `Bearer ${pat}`)
            .json({});
        res.assertStatus(422);
    });

    test("reset-credentials rotates the account password and signs the account out everywhere", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const original = shop.owner_credentials.temporary_password as string;
        const account = await ownerAccount(shop.id);
        await admin()
            .table("account_access_tokens")
            .insert({
                tokenable_id: account.id,
                type: "auth_token",
                hash: "f".repeat(64),
                abilities: JSON.stringify(["*"]),
                created_at: DateTime.utc().toSQL(),
                updated_at: DateTime.utc().toSQL(),
            });
        await client.post(`/api/v1/platform/tenants/${shop.id}/owner/invite`).header("Authorization", `Bearer ${pat}`);
        /** Until the staff guard lands, an admin session is a membership `oat_` token (signup handoff, impersonation). */
        const owner = (await User.query({ client: admin() })
            .where("tenant_id", shop.id)
            .where("role", "owner")
            .firstOrFail()) as User;
        const bearer = (await User.accessTokens.create(owner)).value!.release();
        const profile = () =>
            client.get("/api/v1/admin/profile").header("X-Raayti-Tenant", slug).header("Authorization", `Bearer ${bearer}`);
        (await profile()).assertStatus(200);

        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owner/reset-credentials`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ reason: "Owner locked out" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const next = res.body().data.temporary_password as string;
        assert.notEqual(next, original);

        const after = await admin().from("accounts").where("id", account.id).firstOrFail();
        assert.isTrue(await hash.verify(after.password_hash, next));
        assert.isFalse(await hash.verify(after.password_hash, original));
        assert.lengthOf(await admin().from("account_access_tokens").where("tokenable_id", account.id), 0);
        const live = await admin().from("password_reset_tokens").where("account_id", account.id).whereNull("used_at");
        assert.lengthOf(live, 0, "the reset burns every unused invite");
        (await profile()).assertStatus(401);
    });
});
