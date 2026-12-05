import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import PlatformUser from "#models/platform_user";
import User from "#models/user";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Control-plane console endpoints (overview, tenants CRUD, domains, metrics, plans). All run on the
 * `platform` guard with no tenant context (RULE A) — a shopper/shop token is rejected 401. Happy
 * paths assert against the platform OpenAPI surface. The reserved test tenant (id 100000, slug
 * `test`, plan `starter`) and `plans`/`tenant_domains` survive truncation, so each test cleans up its
 * own provisioned tenants / custom domains / plans by a `cp-` prefix.
 */
function admin() {
    return db.connection("postgres_admin");
}

let nonce = 0;
function uid(): string {
    nonce += 1;
    return `cp-${nonce}-${TEST_TENANT_ID}`;
}

async function operatorToken(client: import("@japa/api-client").ApiClient): Promise<string> {
    await PlatformUser.create({ email: "ops@raayti.dev", passwordHash: "Passw0rd1!", name: "Ops", role: "owner" });
    const login = await client.post("/api/v1/platform/auth/login").json({ email: "ops@raayti.dev", password: "Passw0rd1!" });
    return login.body().data.token.value as string;
}

async function provision(client: import("@japa/api-client").ApiClient, pat: string, slug: string): Promise<number> {
    const res = await client
        .post("/api/v1/platform/tenants")
        .header("Authorization", `Bearer ${pat}`)
        .json({ slug, name: `Shop ${slug}`, plan_key: "starter", currency_code: "IRR", owner_email: `${slug}@owner.test` });
    res.assertStatus(201);
    return Number(res.body().data.id);
}

test.group("Platform console", (group) => {
    group.each.setup(async () => {
        /**
         * Clean the user/customer slate first (CASCADE) so fixed fixture emails (`shopper@raayti.dev`)
         * and provisioned owner users left by a sibling spec sharing the shard can't collide
         * (`users_tenant_email_unique`) or block the `cp-%` tenant delete below via `users.tenant_id`.
         * Same isolation the tenant-scoped specs use.
         */
        await truncatePhase03Tables();
        await admin().from("platform_users").delete();
        await admin().from("tenant_impersonation_events").delete();
        await admin().from("tenant_domains").where("kind", "custom").delete();
        /** Financial rows RESTRICT the tenant delete; billing specs sharing the shard may leave some. */
        await admin().from("payments").delete();
        await admin().from("invoices").delete();
        await admin().from("tenants").whereILike("slug", "cp-%").delete();
        await admin().from("plans").whereILike("key", "cp-%").delete();
    });

    test("overview rejects an anonymous request (401)", async ({ client }) => {
        const res = await client.get("/api/v1/platform/overview");
        res.assertStatus(401);
    });

    test("overview rejects a shopper bearer token (401)", async ({ client }) => {
        const shopper = await User.create({
            email: "shopper@raayti.dev",
            passwordHash: "Passw0rd1!",
            role: "customer",
            locale: "fa",
        });
        const res = await client.get("/api/v1/platform/overview").withGuard("api").loginAs(shopper);
        res.assertStatus(401);
    });

    test("overview returns the fleet rollup", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/overview").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isAtLeast(res.body().data.shops.total, 1);
    });

    test("tenants index lists the fleet with headline KPIs", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/tenants").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isArray(res.body().data);
        const test = res.body().data.find((t: { id: number }) => t.id === TEST_TENANT_ID);
        assert.exists(test);
        assert.properties(test.kpis, ["orders_30d", "revenue_30d", "storage_bytes"]);
        assert.isArray(test.spark);
        assert.lengthOf(test.spark, 14);
        assert.isTrue(test.spark.every((n: unknown) => typeof n === "number"));
    });

    test("tenants index supports a free-text q search", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/tenants?q=test").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isTrue(res.body().data.every((t: { slug: string; name: string }) => /test/i.test(t.slug) || /test/i.test(t.name)));
    });

    test("tenants index rejects an unknown query key (422)", async ({ client }) => {
        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/tenants?bogus=1").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(422);
    });

    test("tenant detail returns profile + usage", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client.get(`/api/v1/platform/tenants/${TEST_TENANT_ID}`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.slug, "test");
        assert.properties(res.body().data.usage, ["products", "orders_total", "customers_total", "storage_bytes"]);
    });

    test("tenant detail 404s for an unknown id", async ({ client }) => {
        const pat = await operatorToken(client);
        const res = await client.get("/api/v1/platform/tenants/99999999").header("Authorization", `Bearer ${pat}`);
        res.assertStatus(404);
    });

    test("provision creates a shop end-to-end and returns its URL", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const res = await client
            .post("/api/v1/platform/tenants")
            .header("Authorization", `Bearer ${pat}`)
            .json({ slug, name: "Aurora", plan_key: "starter", currency_code: "IRR", owner_email: "owner@aurora.test" });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.slug, slug);
        assert.equal(res.body().data.shop_url, `https://${slug}.raayti.com`);
        assert.equal(res.body().data.domains[0].kind, "subdomain");
    });

    test("provision rejects the reserved slug {slug} (422)")
        .with([
            { slug: "admin" },
            { slug: "mail" },
            { slug: "staging" },
            { slug: "grafana" },
            { slug: "no-reply" },
            { slug: "demo" },
        ])
        .run(async ({ client, assert }, { slug }) => {
            const pat = await operatorToken(client);
            const res = await client
                .post("/api/v1/platform/tenants")
                .header("Authorization", `Bearer ${pat}`)
                .json({ slug, name: "X", plan_key: "starter", currency_code: "IRR", owner_email: "x@y.test" });
            res.assertStatus(422);
            assert.equal(res.body().errors[0].field, "slug");
        });

    test("provision rejects a slug another shop holds (422 on the slug field)", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        await provision(client, pat, slug);
        const res = await client
            .post("/api/v1/platform/tenants")
            .header("Authorization", `Bearer ${pat}`)
            .header("Accept-Language", "fa")
            .json({ slug, name: "Again", plan_key: "starter", currency_code: "IRR", owner_email: "again@owner.test" });
        res.assertStatus(422);
        assert.equal(res.body().errors[0].code, "E_PROVISION_FAILED");
        assert.equal(res.body().errors[0].field, "slug");
        assert.equal(res.body().errors[0].message, "این نشانی پیش‌تر ثبت شده است. نشانی دیگری انتخاب کنید.");
    });

    test("provision requires an owner email or phone (422)", async ({ client }) => {
        const pat = await operatorToken(client);
        const res = await client
            .post("/api/v1/platform/tenants")
            .header("Authorization", `Bearer ${pat}`)
            .json({ slug: uid(), name: "X", plan_key: "starter", currency_code: "IRR" });
        res.assertStatus(422);
    });

    test("update changes a shop's name", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const id = await provision(client, pat, uid());
        const res = await client
            .patch(`/api/v1/platform/tenants/${id}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ name: "Renamed" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.name, "Renamed");
    });

    test("templates lists the registry for the console's select", async ({ client, assert }) => {
        (await client.get("/api/v1/platform/templates")).assertStatus(401);
        const pat = await operatorToken(client);
        const res = await client
            .get("/api/v1/platform/templates")
            .header("Authorization", `Bearer ${pat}`)
            .header("Accept-Language", "fa");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const templates = res.body().data as Array<{ key: string; name: string; is_default: boolean; composable: boolean }>;
        assert.deepEqual(
            templates.map((t) => t.key),
            ["bazaar", "default"],
        );
        assert.equal(templates[0]!.name, "بازار");
        assert.deepEqual(
            templates.filter((t) => t.is_default).map((t) => t.key),
            ["bazaar"],
        );
    });

    test("a new shop gets the bazaar template unless the operator picks another", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const id = await provision(client, pat, uid());
        const row = await admin().from("tenants").where("id", id).select("template_key").firstOrFail();
        assert.equal(row.template_key, "bazaar");

        const slug = uid();
        const res = await client
            .post("/api/v1/platform/tenants")
            .header("Authorization", `Bearer ${pat}`)
            .json({
                slug,
                name: "Starter",
                plan_key: "starter",
                currency_code: "IRR",
                owner_email: `${slug}@owner.test`,
                template_key: "default",
            });
        res.assertStatus(201);
        const starter = await admin().from("tenants").where("slug", slug).select("template_key").firstOrFail();
        assert.equal(starter.template_key, "default");
    });

    test("update validates the template against the registry", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const id = await provision(client, pat, uid());
        const bad = await client
            .patch(`/api/v1/platform/tenants/${id}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ template_key: "nope" });
        bad.assertStatus(422);
        assert.equal(bad.body().errors[0].field, "template_key");

        const ok = await client
            .patch(`/api/v1/platform/tenants/${id}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ template_key: "default" });
        ok.assertStatus(200);
        ok.assertAgainstApiSpec();
        assert.equal(ok.body().data.template_key, "default");
    });

    test("update rejects a status change (422 E_USE_LIFECYCLE_ENDPOINT)", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const id = await provision(client, pat, uid());
        const res = await client
            .patch(`/api/v1/platform/tenants/${id}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ name: "Renamed", status: "suspended" });
        res.assertStatus(422);
        assert.equal(res.body().errors[0].code, "E_USE_LIFECYCLE_ENDPOINT");
    });

    test("metrics returns KPIs + a dense series", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client
            .get(`/api/v1/platform/tenants/${TEST_TENANT_ID}/metrics?range=30d`)
            .header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.properties(res.body().data.kpis, ["revenue", "orders", "customers_new", "customers_total", "storage_bytes"]);
        assert.isArray(res.body().data.series);
    });

    test("attach + recheck + detach a custom domain", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const domain = `shop-${nonce + 1}.example.com`;
        const attach = await client
            .post(`/api/v1/platform/tenants/${TEST_TENANT_ID}/domains`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ domain });
        attach.assertStatus(201);
        attach.assertAgainstApiSpec();
        assert.equal(attach.body().data.tls_status, "pending");
        assert.isString(attach.body().data.cname_target);
        const domainId = attach.body().data.id;

        const recheck = await client
            .post(`/api/v1/platform/tenants/${TEST_TENANT_ID}/domains/${domainId}/recheck`)
            .header("Authorization", `Bearer ${pat}`);
        recheck.assertStatus(200);
        recheck.assertAgainstApiSpec();

        const detach = await client
            .delete(`/api/v1/platform/tenants/${TEST_TENANT_ID}/domains/${domainId}`)
            .header("Authorization", `Bearer ${pat}`);
        detach.assertStatus(200);
        detach.assertAgainstApiSpec();
        assert.isTrue(detach.body().data.detached);
    });

    test("attach rejects a duplicate domain (409)", async ({ client }) => {
        const pat = await operatorToken(client);
        const domain = `dup-${nonce + 1}.example.com`;
        await client
            .post(`/api/v1/platform/tenants/${TEST_TENANT_ID}/domains`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ domain });
        const again = await client
            .post(`/api/v1/platform/tenants/${TEST_TENANT_ID}/domains`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ domain });
        again.assertStatus(409);
    });

    test("attach refuses a host on the platform's own apex ({domain}) (422)")
        .with([
            { domain: "api.raayti.com" },
            { domain: "raayti.com" },
            { domain: "someshop.raayti.com" },
            { domain: "x.admin.raayti.com" },
        ])
        .run(async ({ client, assert }, { domain }) => {
            const pat = await operatorToken(client);
            const res = await client
                .post(`/api/v1/platform/tenants/${TEST_TENANT_ID}/domains`)
                .header("Authorization", `Bearer ${pat}`)
                .json({ domain });
            res.assertStatus(422);
            assert.equal(res.body().errors[0].code, "E_DOMAIN_RESERVED");
        });

    test("plans index lists tiers; create + update manage them", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const index = await client.get("/api/v1/platform/plans").header("Authorization", `Bearer ${pat}`);
        index.assertStatus(200);
        index.assertAgainstApiSpec();

        const key = uid();
        const create = await client
            .post("/api/v1/platform/plans")
            .header("Authorization", `Bearer ${pat}`)
            .json({ key, name: "Growth", db_tier: "shared", limits: { max_products: 5000 } });
        create.assertStatus(201);
        create.assertAgainstApiSpec();
        const planId = create.body().data.id;
        assert.equal(create.body().data.limits.max_products, 5000);

        const update = await client
            .patch(`/api/v1/platform/plans/${planId}`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ name: "Growth+", db_tier: "dedicated" });
        update.assertStatus(200);
        update.assertAgainstApiSpec();
        assert.equal(update.body().data.name, "Growth+");
        assert.equal(update.body().data.db_tier, "dedicated");
    });

    test("plans create rejects a duplicate key (409)", async ({ client }) => {
        const pat = await operatorToken(client);
        const res = await client
            .post("/api/v1/platform/plans")
            .header("Authorization", `Bearer ${pat}`)
            .json({ key: "starter", name: "Dup" });
        res.assertStatus(409);
    });
});
