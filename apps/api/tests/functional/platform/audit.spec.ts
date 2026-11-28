import { test } from "@japa/runner";

import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * `platform_audit_log` is written by every existing platform mutation (provision, tenant update,
 * domains, impersonation, owner credentials) and never carries a secret. Also covers the tenant
 * resolution cache being invalidated on a platform write, so the request gate reacts immediately.
 */
async function actionsFor(tenantId: number): Promise<string[]> {
    const rows = await admin().from("platform_audit_log").where("tenant_id", tenantId).orderBy("id", "asc");
    return rows.map((r) => r.action as string);
}

test.group("Platform audit log", (group) => {
    group.each.setup(() => resetPlatformFixtures());

    test("existing mutations each write one audit row with the operator and IP", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const id = shop.id as number;
        const auth = { Authorization: `Bearer ${pat}` };

        (await client.patch(`/api/v1/platform/tenants/${id}`).headers(auth).json({ name: "Renamed" })).assertStatus(200);
        const attach = await client
            .post(`/api/v1/platform/tenants/${id}/domains`)
            .headers(auth)
            .json({ domain: `${uid()}.example.com` });
        attach.assertStatus(201);
        const domainId = attach.body().data.id;
        (await client.post(`/api/v1/platform/tenants/${id}/domains/${domainId}/recheck`).headers(auth)).assertStatus(200);
        (await client.delete(`/api/v1/platform/tenants/${id}/domains/${domainId}`).headers(auth)).assertStatus(200);
        (
            await client.post(`/api/v1/platform/tenants/${id}/impersonate`).headers(auth).json({ reason: "Support ticket" })
        ).assertStatus(200);
        (await client.post(`/api/v1/platform/tenants/${id}/owner/invite`).headers(auth)).assertStatus(200);
        (
            await client
                .post(`/api/v1/platform/tenants/${id}/owner/reset-credentials`)
                .headers(auth)
                .json({ reason: "Locked out" })
        ).assertStatus(200);

        assert.deepEqual(await actionsFor(id), [
            "tenant.provision",
            "tenant.update",
            "domain.attach",
            "domain.recheck",
            "domain.detach",
            "tenant.impersonate",
            "tenant.owner_invite",
            "tenant.owner_reset_credentials",
        ]);
        const operator = await admin().from("platform_users").where("email", "ops@calibra.dev").first();
        const rows = await admin().from("platform_audit_log").where("tenant_id", id);
        assert.isTrue(
            rows.every((r) => Number(r.actor_platform_user_id) === Number(operator.id) && typeof r.ip_address === "string"),
        );
    });

    test("no password ever lands in the audit payload", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const reset = await client
            .post(`/api/v1/platform/tenants/${shop.id}/owner/reset-credentials`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ reason: "Owner asked" });
        reset.assertStatus(200);

        const rows = await admin().from("platform_audit_log").where("tenant_id", shop.id);
        const dump = JSON.stringify(rows.map((r) => r.payload));
        assert.notInclude(dump, shop.owner_credentials.temporary_password);
        assert.notInclude(dump, reset.body().data.temporary_password);
        assert.notInclude(dump, "temporary_password");
    });

    test("a platform status change reaches the tenant gate immediately (cache invalidated)", async ({ client }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });

        (await client.get("/api/v1/storefront/tenant").header("X-Calibra-Tenant", slug)).assertStatus(200);
        (
            await client
                .post(`/api/v1/platform/tenants/${shop.id}/suspend`)
                .header("Authorization", `Bearer ${pat}`)
                .json({ reason_code: "abuse", reason: "Fraud report" })
        ).assertStatus(200);
        (await client.get("/api/v1/storefront/tenant").header("X-Calibra-Tenant", slug)).assertStatus(503);
    });
});
