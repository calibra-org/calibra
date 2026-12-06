import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { AccountFactory } from "#database/factories/account_factory";
import User from "#models/user";
import { staffBearer } from "#tests/helpers/members";
import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * A shop's owners as the console manages them (`docs/multi-workspace.md` §5.1). An owner is a
 * `role = 'owner'` membership linked to a global account; adding attaches a verified account or
 * creates one, removal is soft and never leaves the shop without an owner.
 */
function errorCode(body: unknown): string | undefined {
    return (body as { errors?: Array<{ code?: string }> }).errors?.[0]?.code;
}

async function shopWithOwner(client: ApiClient) {
    const pat = await operatorToken(client);
    const slug = uid();
    const shop = await provisionShop(client, pat, slug, { send_invite: false });
    return { pat, slug, shop: shop as { id: number; owner_credentials: { login: string; temporary_password: string } | null } };
}

/** A global account token (`act_`) for the membership's account. */
async function bearerFor(userId: number): Promise<string> {
    const user = (await User.query({ client: admin() }).where("id", userId).firstOrFail()) as User;
    return staffBearer(user);
}

test.group("Platform shop owners", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("anonymous is 401", async ({ client }) => {
        (await client.get("/api/v1/platform/tenants/1/owners")).assertStatus(401);
        (await client.post("/api/v1/platform/tenants/1/owners").json({ email: "x@y.test" })).assertStatus(401);
        (await client.delete("/api/v1/platform/tenants/1/owners/1")).assertStatus(401);
    });

    test("lists the provisioned owner with the account's email", async ({ client, assert }) => {
        const { pat, slug, shop } = await shopWithOwner(client);
        const res = await client.get(`/api/v1/platform/tenants/${shop.id}/owners`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const rows = (res.body() as { data: Array<{ email: string }> }).data;
        assert.deepEqual(
            rows.map((row) => row.email),
            [`${slug}@owner.test`],
        );
        (await client.get("/api/v1/platform/tenants/987654321/owners").header("Authorization", `Bearer ${pat}`)).assertStatus(
            404,
        );
    });

    test("adding a new email creates an account and an owner membership, with a one-time password", async ({
        client,
        assert,
    }) => {
        const { pat, shop } = await shopWithOwner(client);
        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owners`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ email: "Partner@Shop.Test", display_name: "Partner" });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const { owner, credentials } = (res.body() as { data: { owner: { id: number; email: string }; credentials: any } }).data;
        assert.equal(owner.email, "partner@shop.test");
        assert.equal(credentials.login, "partner@shop.test");
        assert.isAtLeast(credentials.temporary_password.length, 20);

        const row = await admin().from("users").where("id", Number(owner.id)).firstOrFail();
        assert.equal(row.role, "owner");
        assert.isNull(row.email);
        assert.isNull(row.password_hash);
        const account = await admin().from("accounts").where("id", row.account_id).firstOrFail();
        assert.equal(account.email, "partner@shop.test");
        assert.isNull(account.email_verified_at);

        const audit = await admin()
            .from("platform_audit_log")
            .where("action", "tenant.owner_add")
            .where("tenant_id", Number(shop.id))
            .first();
        assert.equal(audit.payload.user_id, owner.id);
        assert.notInclude(JSON.stringify(audit.payload), credentials.temporary_password);

        const listed = await client.get(`/api/v1/platform/tenants/${shop.id}/owners`).header("Authorization", `Bearer ${pat}`);
        assert.lengthOf((listed.body() as { data: unknown[] }).data, 2);
    });

    test("adding a verified account's email attaches it: no credentials, its password untouched", async ({ client, assert }) => {
        const { pat, shop } = await shopWithOwner(client);
        const account = await AccountFactory.merge({ email: `verified-${uid()}@shop.test` }).create();
        const before = (await admin().from("accounts").where("id", Number(account.id)).firstOrFail()).password_hash;

        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owners`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ email: account.email });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const { owner, credentials } = (res.body() as { data: { owner: { id: number }; credentials: unknown } }).data;
        assert.isNull(credentials);
        const row = await admin().from("users").where("id", Number(owner.id)).firstOrFail();
        assert.equal(Number(row.account_id), Number(account.id));
        assert.equal((await admin().from("accounts").where("id", Number(account.id)).firstOrFail()).password_hash, before);
    });

    test("an unverified account holding the email is 409 E_ACCOUNT_UNVERIFIED, nothing written", async ({ client, assert }) => {
        const { pat, shop } = await shopWithOwner(client);
        const email = `unverified-${uid()}@shop.test`;
        const account = await AccountFactory.merge({ email, emailVerifiedAt: null }).create();
        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owners`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ email });
        res.assertStatus(409);
        assert.equal(errorCode(res.body()), "E_ACCOUNT_UNVERIFIED");
        assert.isNull(
            await admin().from("users").where("tenant_id", Number(shop.id)).where("account_id", Number(account.id)).first(),
        );
    });

    test("refuses an email that already owns the shop; a shopper with that email is no obstacle", async ({ client, assert }) => {
        const { pat, slug, shop } = await shopWithOwner(client);
        const again = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owners`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ email: `${slug}@owner.test` });
        again.assertStatus(409);
        assert.equal(errorCode(again.body()), "E_OWNER_EXISTS");

        await admin()
            .table("users")
            .insert({ tenant_id: shop.id, email: "buyer@shop.test", password_hash: "x", role: "customer", locale: "fa" });
        const shared = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owners`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ email: "buyer@shop.test" });
        shared.assertStatus(201);
        const shopper = await admin()
            .from("users")
            .where("tenant_id", Number(shop.id))
            .where("email", "buyer@shop.test")
            .firstOrFail();
        assert.equal(shopper.role, "customer", "the shopper row is never promoted");
    });

    test("an existing admin membership of the account is promoted to owner, not duplicated", async ({ client, assert }) => {
        const { pat, shop } = await shopWithOwner(client);
        const account = await AccountFactory.merge({ email: `member-${uid()}@shop.test` }).create();
        const [member] = await admin()
            .table("users")
            .insert({ tenant_id: shop.id, account_id: Number(account.id), role: "staff", locale: "fa" })
            .returning(["id"]);

        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owners`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ email: account.email });
        res.assertStatus(201);
        assert.equal(Number((res.body() as { data: { owner: { id: number } } }).data.owner.id), Number(member.id));
        const rows = await admin().from("users").where("tenant_id", Number(shop.id)).where("account_id", Number(account.id));
        assert.lengthOf(rows, 1);
        assert.equal(rows[0].role, "owner");
    });

    test("never removes the last owner", async ({ client, assert }) => {
        const { pat, shop } = await shopWithOwner(client);
        const owner = await admin().from("users").where("tenant_id", Number(shop.id)).where("role", "owner").firstOrFail();
        const res = await client
            .delete(`/api/v1/platform/tenants/${shop.id}/owners/${owner.id}`)
            .header("Authorization", `Bearer ${pat}`);
        res.assertStatus(409);
        assert.equal(errorCode(res.body()), "E_LAST_OWNER");
        assert.isNull((await admin().from("users").where("id", Number(owner.id)).firstOrFail()).deleted_at);
        (
            await client.delete(`/api/v1/platform/tenants/${shop.id}/owners/987654321`).header("Authorization", `Bearer ${pat}`)
        ).assertStatus(404);
    });

    test("removing an owner is soft: the shop answers 404, the account lives, history keeps naming them", async ({
        client,
        assert,
    }) => {
        const { pat, slug, shop } = await shopWithOwner(client);
        const added = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owners`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ email: "leaving@shop.test" });
        const { owner } = (added.body() as { data: { owner: { id: number } } }).data;
        const bearer = await bearerFor(owner.id);

        const [customer] = await admin()
            .table("customers")
            .insert({ tenant_id: shop.id, first_name: "Lea", last_name: "Ving" })
            .returning(["id"]);
        await admin()
            .table("customer_notes")
            .insert({ tenant_id: shop.id, customer_id: customer.id, author_user_id: owner.id, body: "VIP" });

        const res = await client
            .delete(`/api/v1/platform/tenants/${shop.id}/owners/${owner.id}`)
            .header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();

        const row = await admin().from("users").where("id", Number(owner.id)).firstOrFail();
        assert.isNotNull(row.deleted_at);
        assert.isOk(await admin().from("accounts").where("id", row.account_id).first(), "the account outlives the membership");
        assert.lengthOf(await admin().from("auth_access_tokens").where("tokenable_id", Number(owner.id)), 0);
        (
            await client
                .get("/api/v1/admin/membership")
                .header("X-Raayti-Tenant", slug)
                .header("Authorization", `Bearer ${bearer}`)
        ).assertStatus(404);
        const audit = await admin()
            .from("platform_audit_log")
            .where("action", "tenant.owner_remove")
            .where("tenant_id", Number(shop.id))
            .first();
        assert.equal(audit.payload.user_id, owner.id);
        const listed = await client.get(`/api/v1/platform/tenants/${shop.id}/owners`).header("Authorization", `Bearer ${pat}`);
        assert.lengthOf((listed.body() as { data: unknown[] }).data, 1);

        /** The shop's remaining owner still sees who wrote the note. */
        const remaining = await admin()
            .from("users")
            .where("tenant_id", Number(shop.id))
            .where("role", "owner")
            .whereNull("deleted_at")
            .firstOrFail();
        const notes = await client
            .get(`/api/v1/admin/customers/${customer.id}/notes`)
            .header("X-Raayti-Tenant", slug)
            .header("Authorization", `Bearer ${await bearerFor(Number(remaining.id))}`);
        notes.assertStatus(200);
        const note = (notes.body() as { data: Array<{ author: { id: string; email: string } | null }> }).data[0]!;
        assert.deepEqual(note.author, { id: String(owner.id), email: "leaving@shop.test" });
    });
});
