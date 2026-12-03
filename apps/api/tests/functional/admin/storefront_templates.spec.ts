import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { storefrontConfig } from "#config/storefront";
import { drainStorefrontRevalidation, resetStorefrontRevalidation } from "#services/storefront_revalidate/notifier";
import { setRevalidateTransport } from "#services/storefront_revalidate/sender";
import { resolveTenantByRef } from "#services/tenant_resolver";
import { auditCount, createCustomer, createOwner, useTemplate } from "#tests/helpers/composer";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

/**
 * Online store → Shop template (`AdminStorefrontTemplatesController`): the owner lists the
 * templates and activates one. Activation is owner-only, validated against the registry, audited, a
 * no-op when unchanged, and busts the tenant resolution cache plus the shop's whole storefront cache
 * (`t:{slug}`) exactly like the console's tenant PATCH. The storefront webhook transport is faked.
 */

const TEMPLATES_URL = "/api/v1/admin/storefront/templates";
const TEMPLATE_URL = "/api/v1/admin/storefront/template";

interface Picker {
    current: string;
    preview_allowed: boolean;
    templates: Array<{
        key: string;
        name: string;
        pitch: string;
        features: string[];
        composable: boolean;
        preview_image: string;
        is_default: boolean;
        is_current: boolean;
        preview_url: string | null;
    }>;
}

const sent: Array<{ tenant_slug: string; tags: string[] }> = [];

async function templateKey(): Promise<string> {
    const row = await db.connection("postgres_admin").from("tenants").where("id", TEST_TENANT_ID).select("template_key").first();
    return String(row.template_key);
}

test.group("Admin storefront templates", (group) => {
    const saved = { ...storefrontConfig.revalidate };

    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await useTemplate("default");
        sent.length = 0;
        storefrontConfig.revalidate.url = "http://web.internal:3000/internal/revalidate";
        storefrontConfig.revalidate.secret = "templates-test-secret";
        storefrontConfig.revalidate.coalesceMs = 60_000;
        resetStorefrontRevalidation();
        setRevalidateTransport(async (_url, init) => {
            sent.push(JSON.parse(init.body));
            return { status: 204 };
        });
        return async () => {
            resetStorefrontRevalidation();
            setRevalidateTransport(null);
            Object.assign(storefrontConfig.revalidate, saved);
            await truncate();
        };
    });
    group.teardown(async () => {
        await useTemplate("default");
    });

    test("requires an owner: anonymous 401, a customer token 403", async ({ client }) => {
        (await client.get(TEMPLATES_URL)).assertStatus(401);
        (await client.put(TEMPLATE_URL).json({ template_key: "bazaar" })).assertStatus(401);
        const shopper = await createCustomer();
        (await client.get(TEMPLATES_URL).withGuard("api").loginAs(shopper)).assertStatus(403);
        (await client.put(TEMPLATE_URL).withGuard("api").loginAs(shopper).json({ template_key: "bazaar" })).assertStatus(403);
    });

    test("lists the registry in the request locale with the shop's current template", async ({ client, assert }) => {
        const owner = await createOwner();
        const res = await client.get(TEMPLATES_URL).header("Accept-Language", "fa").withGuard("api").loginAs(owner);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body().data as Picker;
        assert.equal(body.current, "default");
        assert.isTrue(body.preview_allowed);
        assert.deepEqual(
            body.templates.map((t) => t.key),
            ["bazaar", "default"],
        );
        const [bazaar, starter] = body.templates;
        assert.equal(bazaar!.name, "بازار");
        assert.isTrue(bazaar!.composable);
        assert.isTrue(bazaar!.is_default);
        assert.isFalse(bazaar!.is_current);
        assert.equal(bazaar!.preview_image, "/template-previews/bazaar.webp");
        assert.isAbove(bazaar!.features.length, 2);
        assert.match(bazaar!.preview_url!, /\/\?template=bazaar$/);
        assert.isFalse(starter!.composable);
        assert.isTrue(starter!.is_current);
        /** The current template's link clears a preview the owner left on. */
        assert.match(starter!.preview_url!, /\/\?template=$/);

        const en = await client.get(TEMPLATES_URL).header("Accept-Language", "en").withGuard("api").loginAs(owner);
        assert.equal((en.body().data as Picker).templates[0]!.name, "Bazaar");
    });

    test("rejects a template the registry does not know (422)", async ({ client, assert }) => {
        const owner = await createOwner();
        const res = await client.put(TEMPLATE_URL).withGuard("api").loginAs(owner).json({ template_key: "nope" });
        res.assertStatus(422);
        assert.equal(res.body().errors[0].field, "template_key");
        (await client.put(TEMPLATE_URL).withGuard("api").loginAs(owner).json({})).assertStatus(422);
        assert.equal(await templateKey(), "default");
        assert.equal(await auditCount("storefront.template.update"), 0);
    });

    test("activating a template switches the shop, audits it and busts its caches", async ({ client, assert }) => {
        const owner = await createOwner();
        /** Warm the resolution cache the storefront proxy and the request gate read. */
        assert.equal((await resolveTenantByRef(String(TEST_TENANT_ID)))?.templateKey, "default");

        const res = await client.put(TEMPLATE_URL).withGuard("api").loginAs(owner).json({ template_key: "bazaar" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body().data as Picker;
        assert.equal(body.current, "bazaar");
        assert.isTrue(body.templates.find((t) => t.key === "bazaar")!.is_current);

        assert.equal(await templateKey(), "bazaar");
        assert.equal((await resolveTenantByRef(String(TEST_TENANT_ID)))?.templateKey, "bazaar");

        const audit = await db.from("admin_audit_log").where("action", "storefront.template.update").firstOrFail();
        assert.equal(Number(audit.actor_user_id), Number(owner.id));
        assert.equal(audit.entity_kind, "tenant");
        assert.equal(Number(audit.entity_id), TEST_TENANT_ID);
        assert.deepEqual(audit.payload, { from: "default", to: "bazaar" });

        await drainStorefrontRevalidation();
        assert.deepEqual(
            sent.filter((s) => s.tenant_slug === TEST_TENANT_SLUG).flatMap((s) => s.tags),
            [`t:${TEST_TENANT_SLUG}`],
        );

        const after = await client.get(TEMPLATES_URL).withGuard("api").loginAs(owner);
        assert.equal((after.body().data as Picker).current, "bazaar");
    });

    test("activating the current template is a no-op: no write, no audit, no purge", async ({ client, assert }) => {
        await useTemplate("bazaar");
        const owner = await createOwner();
        const before = await db
            .connection("postgres_admin")
            .from("tenants")
            .where("id", TEST_TENANT_ID)
            .select("updated_at")
            .first();

        const res = await client.put(TEMPLATE_URL).withGuard("api").loginAs(owner).json({ template_key: "bazaar" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal((res.body().data as Picker).current, "bazaar");

        const row = await db
            .connection("postgres_admin")
            .from("tenants")
            .where("id", TEST_TENANT_ID)
            .select("updated_at")
            .first();
        assert.equal(new Date(row.updated_at).getTime(), new Date(before.updated_at).getTime());
        assert.equal(await auditCount("storefront.template.update"), 0);
        await drainStorefrontRevalidation();
        assert.lengthOf(sent, 0);
    });

    test("switching back keeps the shop's saved design for the composable template", async ({ client, assert }) => {
        const owner = await createOwner();
        await db.table("storefront_designs").insert({
            tenant_id: TEST_TENANT_ID,
            template_key: "bazaar",
            draft: JSON.stringify({ v: 1 }),
            draft_hash: "kept",
            draft_revision: 1,
            draft_updated_at: new Date(),
            created_at: new Date(),
            updated_at: new Date(),
        });
        (await client.put(TEMPLATE_URL).withGuard("api").loginAs(owner).json({ template_key: "bazaar" })).assertStatus(200);
        (await client.put(TEMPLATE_URL).withGuard("api").loginAs(owner).json({ template_key: "default" })).assertStatus(200);
        (await client.put(TEMPLATE_URL).withGuard("api").loginAs(owner).json({ template_key: "bazaar" })).assertStatus(200);
        const design = await db
            .from("storefront_designs")
            .where("tenant_id", TEST_TENANT_ID)
            .where("template_key", "bazaar")
            .first();
        assert.equal(String(design?.draft_hash).trim(), "kept");
        assert.equal(await auditCount("storefront.template.update"), 3);
    });
});
