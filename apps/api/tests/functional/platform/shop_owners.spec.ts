import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * A shop's owners, managed from the console only. Every admin account is an owner; a shop may have
 * several and always keeps one. Removing an owner deletes the account, but its audit and history
 * rows keep the actor (id, and the email through `deleted_admins`).
 */
async function ownerLogin(client: ApiClient, slug: string, email: string, password: string) {
    return client.post("/api/v1/auth/login").header("X-Calibra-Tenant", slug).json({ email, password });
}

function errorCode(body: unknown): string | undefined {
    return (body as { errors?: Array<{ code?: string }> }).errors?.[0]?.code;
}

async function shopWithOwner(client: ApiClient) {
    const pat = await operatorToken(client);
    const slug = uid();
    const shop = await provisionShop(client, pat, slug, { send_invite: false });
    return { pat, slug, shop: shop as { id: number; owner_credentials: { login: string; temporary_password: string } } };
}

test.group("Platform shop owners", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("anonymous is 401", async ({ client }) => {
        (await client.get("/api/v1/platform/tenants/1/owners")).assertStatus(401);
        (await client.post("/api/v1/platform/tenants/1/owners").json({ email: "x@y.test" })).assertStatus(401);
        (await client.delete("/api/v1/platform/tenants/1/owners/1")).assertStatus(401);
    });

    test("lists the provisioned owner", async ({ client, assert }) => {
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

    test("adds a second owner who can sign in to the admin once, with a one-time password", async ({ client, assert }) => {
        const { pat, slug, shop } = await shopWithOwner(client);
        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owners`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ email: "Partner@Shop.Test", display_name: "Partner" });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const { owner, credentials } = (res.body() as { data: { owner: { id: number; email: string }; credentials: any } }).data;
        assert.equal(owner.email, "partner@shop.test");
        assert.isAtLeast(credentials.temporary_password.length, 20);

        const login = await ownerLogin(client, slug, credentials.login, credentials.temporary_password);
        login.assertStatus(200);
        const bearer = (login.body() as { token: { value: string } }).token.value;
        const me = await client
            .get("/api/v1/auth/me")
            .header("X-Calibra-Tenant", slug)
            .header("Authorization", `Bearer ${bearer}`);
        assert.isTrue((me.body() as { is_shop_owner: boolean }).is_shop_owner);

        const row = await admin().from("users").where("id", owner.id).first();
        assert.equal(row.role, "admin");
        assert.isTrue(row.is_shop_owner);
        const audit = await admin()
            .from("platform_audit_log")
            .where("action", "tenant.owner_add")
            .where("tenant_id", shop.id)
            .first();
        assert.equal(audit.payload.user_id, owner.id);
        assert.notInclude(JSON.stringify(audit.payload), credentials.temporary_password);

        const listed = await client.get(`/api/v1/platform/tenants/${shop.id}/owners`).header("Authorization", `Bearer ${pat}`);
        assert.lengthOf((listed.body() as { data: unknown[] }).data, 2);
    });

    test("refuses an email that already owns the shop or belongs to a shopper", async ({ client, assert }) => {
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
        const shopper = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owners`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ email: "buyer@shop.test" });
        shopper.assertStatus(409);
        assert.equal(errorCode(shopper.body()), "E_EMAIL_IS_SHOPPER");
        assert.equal((await admin().from("users").where("email", "buyer@shop.test").first()).role, "customer");
    });

    test("never removes the last owner", async ({ client, assert }) => {
        const { pat, shop } = await shopWithOwner(client);
        const owner = await admin().from("users").where("tenant_id", shop.id).where("role", "admin").firstOrFail();
        const res = await client
            .delete(`/api/v1/platform/tenants/${shop.id}/owners/${owner.id}`)
            .header("Authorization", `Bearer ${pat}`);
        res.assertStatus(409);
        assert.equal(errorCode(res.body()), "E_LAST_OWNER");
        assert.isOk(await admin().from("users").where("id", owner.id).first());
        (
            await client.delete(`/api/v1/platform/tenants/${shop.id}/owners/987654321`).header("Authorization", `Bearer ${pat}`)
        ).assertStatus(404);
    });

    test("removing an owner deletes the account and its sessions; history keeps naming them", async ({ client, assert }) => {
        const { pat, slug, shop } = await shopWithOwner(client);
        const added = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owners`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ email: "leaving@shop.test" });
        const { owner, credentials } = (added.body() as { data: { owner: { id: number }; credentials: any } }).data;
        const login = await ownerLogin(client, slug, credentials.login, credentials.temporary_password);
        const bearer = (login.body() as { token: { value: string } }).token.value;

        const [customer] = await admin()
            .table("customers")
            .insert({ tenant_id: shop.id, user_id: owner.id, first_name: "Lea", last_name: "Ving" })
            .returning(["id"]);
        await admin()
            .table("customer_notes")
            .insert({ tenant_id: shop.id, customer_id: customer.id, author_user_id: owner.id, body: "VIP" });
        await admin()
            .table("admin_audit_log")
            .insert({ tenant_id: shop.id, actor_user_id: owner.id, action: "order.update", entity_kind: "order", payload: "{}" });

        const res = await client
            .delete(`/api/v1/platform/tenants/${shop.id}/owners/${owner.id}`)
            .header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();

        assert.isNull(await admin().from("users").where("id", owner.id).first());
        (
            await client.get("/api/v1/auth/me").header("X-Calibra-Tenant", slug).header("Authorization", `Bearer ${bearer}`)
        ).assertStatus(401);
        assert.isNull((await admin().from("customers").where("id", customer.id).first()).user_id);
        assert.equal((await admin().from("admin_audit_log").where("tenant_id", shop.id).first()).actor_user_id, owner.id);
        const tombstone = await admin().from("deleted_admins").where("user_id", owner.id).first();
        assert.equal(tombstone.email, "leaving@shop.test");
        assert.equal(Number(tombstone.tenant_id), shop.id);
        const audit = await admin()
            .from("platform_audit_log")
            .where("action", "tenant.owner_remove")
            .where("tenant_id", shop.id)
            .first();
        assert.equal(audit.payload.user_id, owner.id);

        /** The shop's remaining owner still sees who wrote the note. */
        const remaining = await ownerLogin(client, slug, shop.owner_credentials.login, shop.owner_credentials.temporary_password);
        const ownerBearer = (remaining.body() as { token: { value: string } }).token.value;
        const notes = await client
            .get(`/api/v1/admin/customers/${customer.id}/notes`)
            .header("X-Calibra-Tenant", slug)
            .header("Authorization", `Bearer ${ownerBearer}`);
        notes.assertStatus(200);
        const note = (notes.body() as { data: Array<{ author: { id: string; email: string } | null }> }).data[0]!;
        assert.deepEqual(note.author, { id: String(owner.id), email: "leaving@shop.test" });
    });
});
