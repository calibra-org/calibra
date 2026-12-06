import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { AccountFactory } from "#factories/account_factory";
import Account from "#models/account";
import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

async function auditCount(action: string, accountId: number): Promise<number> {
    const row = await admin()
        .from("platform_audit_log")
        .where("action", action)
        .where("entity_id", String(accountId))
        .count("* as n")
        .first();
    return Number(row?.n ?? 0);
}

async function tokenCount(accountId: number): Promise<number> {
    const row = await admin().from("account_access_tokens").where("tokenable_id", String(accountId)).count("* as n").first();
    return Number(row?.n ?? 0);
}

/**
 * Console → Accounts (`docs/multi-workspace.md` §5.1): search, an account's memberships and shop
 * usage, the shop cap override (audited; a same value writes nothing), deactivation, and the
 * account-wide credentials reset that signs every device out.
 */
test.group("platform / accounts", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("401; the list searches by email, phone digits and name", async ({ client, assert }) => {
        (await client.get("/api/v1/platform/accounts")).assertStatus(401);
        const pat = await operatorToken(client);
        await AccountFactory.merge({ email: "sara@accounts.test", displayName: "سارا", phone: "09121112233" }).create();
        await AccountFactory.merge({ email: "reza@accounts.test" }).create();

        const all = await client.get("/api/v1/platform/accounts").bearerToken(pat);
        all.assertStatus(200);
        all.assertAgainstApiSpec();
        assert.isAtLeast(all.body().data.length, 2);

        for (const q of ["sara@", "۰۹۱۲۱۱۱", "+98912111", "سارا"]) {
            const res = await client.get("/api/v1/platform/accounts").qs({ q }).bearerToken(pat);
            res.assertStatus(200);
            assert.deepEqual(
                res.body().data.map((a: { email: string }) => a.email),
                ["sara@accounts.test"],
                `q=${q}`,
            );
        }
    });

    test("the detail lists every membership and the shop usage", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const owner = await admin().from("users").where("tenant_id", shop.id).where("role", "owner").firstOrFail();
        await admin().from("tenants").where("id", shop.id).update({ created_by_account_id: owner.account_id });

        const res = await client.get(`/api/v1/platform/accounts/${owner.account_id}`).bearerToken(pat);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.memberships[0].shop.slug, slug);
        assert.equal(res.body().data.memberships[0].role, "owner");
        assert.deepInclude(res.body().data.shops, { used: 1, max: 5, max_override: null, default_max: 5 });
        (await client.get("/api/v1/platform/accounts/999999").bearerToken(pat)).assertStatus(404);
    });

    test("the shop cap override is audited; the same value writes nothing; null returns to the default", async ({
        client,
        assert,
    }) => {
        const pat = await operatorToken(client);
        const account = await AccountFactory.create();
        const url = `/api/v1/platform/accounts/${account.id}`;

        const raised = await client.patch(url).bearerToken(pat).json({ max_shops: 8 });
        raised.assertStatus(200);
        raised.assertAgainstApiSpec();
        assert.isTrue(raised.body().data.changed);
        assert.equal(raised.body().data.account.shops.max, 8);
        assert.equal(await auditCount("account.max_shops", Number(account.id)), 1);

        const same = await client.patch(url).bearerToken(pat).json({ max_shops: 8 });
        assert.isFalse(same.body().data.changed);
        assert.equal(await auditCount("account.max_shops", Number(account.id)), 1);

        const reset = await client.patch(url).bearerToken(pat).json({ max_shops: null });
        assert.equal(reset.body().data.account.shops.max, 5);
        (await client.patch(url).bearerToken(pat).json({ max_shops: -1 })).assertStatus(422);
    });

    test("deactivation signs the account out; reactivation lifts it", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const account = await AccountFactory.merge({ phone: "09125556677", phoneVerifiedAt: DateTime.utc() }).create();
        await Account.accessTokens.create(account);
        const url = `/api/v1/platform/accounts/${account.id}`;

        const off = await client.patch(url).bearerToken(pat).json({ deactivated: true });
        off.assertStatus(200);
        assert.isTrue(off.body().data.account.deactivated);
        assert.equal(await tokenCount(Number(account.id)), 0);
        assert.equal(await auditCount("account.deactivate", Number(account.id)), 1);

        const refused = await client.post(`${url}/reset-credentials`).bearerToken(pat).json({ reason: "locked out" });
        refused.assertStatus(409);

        const on = await client.patch(url).bearerToken(pat).json({ deactivated: false });
        assert.isFalse(on.body().data.account.deactivated);
        assert.equal(await auditCount("account.reactivate", Number(account.id)), 1);
    });

    test("reset credentials answers a one-time password and revokes every account token", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const account = await AccountFactory.create();
        await Account.accessTokens.create(account);
        await Account.accessTokens.create(account);
        const res = await client
            .post(`/api/v1/platform/accounts/${account.id}/reset-credentials`)
            .bearerToken(pat)
            .json({ reason: "Owner locked out" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isString(res.body().data.temporary_password);
        assert.equal(await tokenCount(Number(account.id)), 0);
        assert.equal(await auditCount("account.reset_credentials", Number(account.id)), 1);
        const login = await client
            .post("/api/v1/staff/auth/login")
            .json({ email: account.email, password: res.body().data.temporary_password });
        login.assertStatus(200);
    });
});
