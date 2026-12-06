import { test } from "@japa/runner";

import { impersonationAbilities } from "#services/auth/impersonation";
import { createMember, staffBearer } from "#tests/helpers/members";
import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";
import { reauthToken } from "#tests/helpers/team";

const CLOSE = "/api/v1/admin/shop/close";

/** A `cp-` shop with an owner and an admin membership, for the close to archive. */
async function closableShop(client: Parameters<typeof operatorToken>[0]) {
    const slug = uid();
    const shop = await provisionShop(client, await operatorToken(client), slug, { send_invite: false });
    const owner = await createMember({ email: `owner-${slug}@close.test`, role: "owner", tenantId: shop.id });
    const adminMember = await createMember({ email: `admin-${slug}@close.test`, role: "admin", tenantId: shop.id });
    return { id: Number(shop.id), slug, owner, adminMember };
}

/**
 * `POST /admin/shop/close` (`docs/multi-workspace.md` §4.2): owners only, never under impersonation,
 * the slug typed back (checked before the proof is spent), a fresh single-use re-auth, and the
 * console's archive with the owner named on the lifecycle event.
 */
test.group("admin / shop close", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("401 without a token; 403 for an admin; 403 under impersonation", async ({ client, assert }) => {
        const shop = await closableShop(client);
        (await client.post(CLOSE).header("X-Raayti-Tenant", shop.slug).json({ confirm_slug: shop.slug })).assertStatus(401);

        const asAdmin = await client
            .post(CLOSE)
            .header("X-Raayti-Tenant", shop.slug)
            .bearerToken(await staffBearer(shop.adminMember))
            .json({ confirm_slug: shop.slug, reauth_token: "rat_x" });
        asAdmin.assertStatus(403);
        assert.equal(asAdmin.body().errors[0].code, "E_ROLE_REQUIRED");
        assert.equal(asAdmin.body().errors[0].required, "owner");

        const impersonated = await client
            .post(CLOSE)
            .header("X-Raayti-Tenant", shop.slug)
            .bearerToken(await staffBearer(shop.owner, impersonationAbilities(1, shop.id)))
            .json({ confirm_slug: shop.slug, reauth_token: "rat_x" });
        impersonated.assertStatus(403);
        assert.equal(impersonated.body().errors[0].code, "E_IMPERSONATION_SCOPE");
    });

    test("a slug mismatch is 422 and leaves the proof unspent; a missing or reused proof is 403", async ({ client, assert }) => {
        const shop = await closableShop(client);
        const bearer = await staffBearer(shop.owner);
        const proof = await reauthToken(client, bearer);

        const mismatch = await client
            .post(CLOSE)
            .header("X-Raayti-Tenant", shop.slug)
            .bearerToken(bearer)
            .json({ confirm_slug: "not-the-shop", reauth_token: proof });
        mismatch.assertStatus(422);
        assert.equal(mismatch.body().errors[0].code, "E_CONFIRM_MISMATCH");

        const missing = await client
            .post(CLOSE)
            .header("X-Raayti-Tenant", shop.slug)
            .bearerToken(bearer)
            .json({ confirm_slug: shop.slug });
        missing.assertStatus(403);
        assert.equal(missing.body().errors[0].code, "E_REAUTH_REQUIRED");

        const closed = await client
            .post(CLOSE)
            .header("X-Raayti-Tenant", shop.slug)
            .bearerToken(bearer)
            .json({ confirm_slug: shop.slug.toUpperCase(), reauth_token: proof, reason: "Moving on" });
        closed.assertStatus(200);
        closed.assertAgainstApiSpec();
        assert.deepEqual(closed.body().data.shop, { id: shop.id, slug: shop.slug, status: "archived" });

        const tenant = await admin().from("tenants").where("id", shop.id).firstOrFail();
        assert.equal(tenant.status, "archived");
        const event = await admin()
            .from("tenant_lifecycle_events")
            .where("tenant_id", shop.id)
            .where("kind", "archived")
            .firstOrFail();
        assert.equal(event.metadata.actor.kind, "owner");
        assert.equal(Number(event.metadata.actor.user_id), Number(shop.owner.id));
        const audit = await admin().from("admin_audit_log").where("tenant_id", shop.id).where("action", "shop.closed").first();
        assert.isNotNull(audit);
    });

    test("a reused proof is refused", async ({ client, assert }) => {
        const first = await closableShop(client);
        const bearer = await staffBearer(first.owner);
        const proof = await reauthToken(client, bearer);
        (
            await client
                .post(CLOSE)
                .header("X-Raayti-Tenant", first.slug)
                .bearerToken(bearer)
                .json({ confirm_slug: first.slug, reauth_token: proof })
        ).assertStatus(200);

        const second = await closableShop(client);
        await admin().from("users").where("id", String(second.owner.id)).update({ account_id: first.owner.accountId });
        await admin()
            .from("users")
            .where("tenant_id", second.id)
            .where("role", "owner")
            .whereNot("id", String(second.owner.id))
            .update({ role: "admin" });
        const reused = await client
            .post(CLOSE)
            .header("X-Raayti-Tenant", second.slug)
            .bearerToken(bearer)
            .json({ confirm_slug: second.slug, reauth_token: proof });
        reused.assertStatus(403);
        assert.equal(reused.body().errors[0].code, "E_REAUTH_REQUIRED");
        assert.equal((await admin().from("tenants").where("id", second.id).firstOrFail()).status, "active");
    });
});
