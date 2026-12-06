import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import env from "#start/env";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { makeUser } from "#tests/helpers/members";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const URL = "/api/v1/admin/shop";
const PASSWORD = "Passw0rd1!";
const CUSTOM_DOMAIN = "shop-spec.example.ir";

function admin() {
    return db.connection("postgres_admin");
}

async function attachCustomDomain(tlsStatus: string) {
    const now = new Date();
    await admin().table("tenant_domains").insert({
        tenant_id: TEST_TENANT_ID,
        domain: CUSTOM_DOMAIN,
        kind: "custom",
        is_primary: false,
        tls_status: tlsStatus,
        created_at: now,
        updated_at: now,
    });
}

test.group("/api/v1/admin/shop", (group) => {
    let savedTemplate: string | undefined;

    group.each.setup(async () => {
        await truncatePhase03Tables();
        savedTemplate = env.get("SHOP_URL_TEMPLATE");
        env.set("SHOP_URL_TEMPLATE", "");
        await admin().from("tenant_domains").where("domain", CUSTOM_DOMAIN).delete();
        return async () => {
            env.set("SHOP_URL_TEMPLATE", savedTemplate ?? "");
            await admin().from("tenant_domains").where("domain", CUSTOM_DOMAIN).delete();
        };
    });

    test("GET requires authentication", async ({ client }) => {
        const res = await client.get(URL);
        res.assertStatus(401);
    });

    test("GET is forbidden for non-admins", async ({ client }) => {
        const shopper = await makeUser({ email: "shopper@raayti.dev", passwordHash: PASSWORD, role: "customer" });
        const res = await client.get(URL).withGuard("api").loginAs(shopper);
        res.assertStatus(403);
    });

    test("GET returns the shop with its live custom domain as the storefront URL", async ({ client, assert }) => {
        await attachCustomDomain("active");
        const owner = await makeUser({ email: "owner@raayti.dev", passwordHash: PASSWORD, role: "owner" });
        const res = await client.get(URL).withGuard("api").loginAs(owner);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.slug, TEST_TENANT_SLUG);
        assert.isString(res.body().data.name);
        assert.equal(res.body().data.storefront_url, `https://${CUSTOM_DOMAIN}`);
    });

    test("GET skips a custom domain that is not live yet", async ({ client, assert }) => {
        await attachCustomDomain("pending");
        const owner = await makeUser({ email: "owner@raayti.dev", passwordHash: PASSWORD, role: "owner" });
        const res = await client.get(URL).withGuard("api").loginAs(owner);
        res.assertStatus(200);
        assert.notInclude(res.body().data.storefront_url, CUSTOM_DOMAIN);
        assert.match(res.body().data.storefront_url, /^https:\/\//);
    });

    test("GET follows SHOP_URL_TEMPLATE when the deployment sets one", async ({ client, assert }) => {
        env.set("SHOP_URL_TEMPLATE", "http://{slug}.shops.localhost:13002/");
        const owner = await makeUser({ email: "owner@raayti.dev", passwordHash: PASSWORD, role: "owner" });
        const res = await client.get(URL).withGuard("api").loginAs(owner);
        res.assertStatus(200);
        assert.equal(res.body().data.storefront_url, `http://${TEST_TENANT_SLUG}.shops.localhost:13002`);
    });
});
