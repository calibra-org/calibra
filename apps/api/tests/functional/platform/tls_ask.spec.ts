import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { normalizeAskDomain } from "#controllers/internal/tls_ask_controller";
import { isInternalAddress } from "#middleware/internal_network_middleware";
import { operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";

/**
 * `GET /internal/tls/ask` — Caddy's on-demand TLS gate. A 2xx authorises a certificate, so only
 * hosts mapped to a live, active tenant may pass, and only for direct private-network callers.
 */
test.group("Internal TLS ask", (group) => {
    group.each.setup(() => resetPlatformFixtures());
    /** Provisioned `cp-` shops carry their own default gateways; sweep them so later specs see only the suite tenant's. */
    group.teardown(() => resetPlatformFixtures());

    test("allows the subdomain of an active shop", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        await provisionShop(client, pat, slug, { send_invite: false });

        const res = await client.get("/internal/tls/ask").qs({ domain: `${slug.toUpperCase()}.raayti.com.` });
        res.assertStatus(200);
        assert.isTrue(res.body().allowed);
    });

    test("refuses a host no tenant owns", async ({ client }) => {
        const res = await client.get("/internal/tls/ask").qs({ domain: "stranger.example.com" });
        res.assertStatus(404);
    });

    test("refuses a suspended shop", async ({ client }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const suspended = await client
            .post(`/api/v1/platform/tenants/${shop.id}/suspend`)
            .header("Authorization", `Bearer ${pat}`)
            .json({ reason_code: "non_payment", reason: "unpaid" });
        suspended.assertStatus(200);

        const res = await client.get("/internal/tls/ask").qs({ domain: `${slug}.raayti.com` });
        res.assertStatus(404);
    });

    test("refuses platform hosts on the shared apex as shops ({domain})")
        .with([
            { domain: "api.raayti.com" },
            { domain: "console.raayti.com" },
            { domain: "admin.raayti.com" },
            { domain: "www.raayti.com" },
            { domain: "media.raayti.com" },
            { domain: "mail.raayti.com" },
            { domain: "staging.raayti.com" },
            { domain: "Grafana.Raayti.com." },
            { domain: "raayti.com" },
            { domain: "demo.staging.raayti.com" },
        ])
        .run(async ({ client, assert }, { domain }) => {
            const res = await client.get("/internal/tls/ask").qs({ domain });
            res.assertStatus(404);
            assert.equal(res.body().reason, "platform_host");
        });

    test("refuses a platform host even when a tenant_domains row names it", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        await db
            .connection("postgres_admin")
            .table("tenant_domains")
            .insert({ tenant_id: shop.id, domain: "status.raayti.com", kind: "custom", is_primary: false, tls_status: "active" });

        const res = await client.get("/internal/tls/ask").qs({ domain: "status.raayti.com" });
        res.assertStatus(404);
        assert.equal(res.body().reason, "platform_host");
        (await client.get("/internal/tls/ask").qs({ domain: `${slug}.raayti.com` })).assertStatus(200);
    });

    test("rejects a missing or malformed domain (400)", async ({ client }) => {
        (await client.get("/internal/tls/ask")).assertStatus(400);
        (await client.get("/internal/tls/ask").qs({ domain: "not a host" })).assertStatus(400);
    });

    test("hides itself from requests relayed by the edge proxy", async ({ client }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        await provisionShop(client, pat, slug, { send_invite: false });

        const res = await client
            .get("/internal/tls/ask")
            .qs({ domain: `${slug}.raayti.com` })
            .header("X-Forwarded-For", "203.0.113.9");
        res.assertStatus(404);
    });
});

test.group("Internal TLS ask helpers", () => {
    test("isInternalAddress({address}) → {expected}")
        .with([
            { address: "127.0.0.1", expected: true },
            { address: "::ffff:172.18.0.5", expected: true },
            { address: "10.1.2.3", expected: true },
            { address: "192.168.1.10", expected: true },
            { address: "::1", expected: true },
            { address: "fd00::1", expected: true },
            { address: "172.32.0.1", expected: false },
            { address: "203.0.113.9", expected: false },
            { address: "2001:db8::1", expected: false },
            { address: undefined, expected: false },
        ])
        .run(({ assert }, { address, expected }) => {
            assert.strictEqual(isInternalAddress(address), expected);
        });

    test("normalizeAskDomain({raw}) → {expected}")
        .with([
            { raw: "Shop.Example.IR.", expected: "shop.example.ir" },
            { raw: "a.b", expected: null },
            { raw: "localhost", expected: null },
            { raw: "bad_host.example.com", expected: null },
            { raw: ["x.example.com"], expected: null },
        ])
        .run(({ assert }, { raw, expected }) => {
            assert.strictEqual(normalizeAskDomain(raw), expected);
        });
});
