import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { UserFactory } from "#database/factories/user_factory";
import { DomainProbeService, type ProbeAdapters, setDomainProbeAdapters } from "#services/platform/domain_probe_service";
import { normalizeDomainInput, recordFor } from "#services/platform/shop_domains";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const ENDPOINT = "/api/v1/admin/domains";
const SERVER = "203.0.113.7";
/** The shop's Raayti address, which the reserved test shop has no row for. */
const OWN = "domains-spec.raayti.com";
const admin = () => db.connection("postgres_admin");
const member = (role: "owner" | "admin" | "staff" = "admin") => UserFactory.apply(role).create();

const missing = () => Promise.reject(Object.assign(new Error("not found"), { code: "ENOTFOUND" }));
const offline: ProbeAdapters = { dns: { resolveCname: missing, resolve4: missing }, tls: missing };

/** DNS where every host in `pointed` has the server's address and serves a valid certificate. */
function network(pointed: string[]): ProbeAdapters {
    const nodata = () => Promise.reject(Object.assign(new Error("no data"), { code: "ENODATA" }));
    return {
        dns: {
            resolveCname: nodata,
            resolve4: (host) => (pointed.includes(host) || host.endsWith(".raayti.com") ? Promise.resolve([SERVER]) : missing()),
        },
        tls: () =>
            Promise.resolve({ authorized: true, authorizationError: null, validTo: new Date("2099-01-01"), issuer: "Test CA" }),
    };
}

interface DomainBody {
    id: number;
    domain: string;
    kind: string;
    state: string;
    is_main: boolean;
    record: { type: string; name: string; value: string | null } | null;
}

test.group("Admin / domains", (group) => {
    group.each.setup(async () => {
        await (
            await testUtils.db().truncate()
        )();
        await admin().from("tenant_domains").where("domain", OWN).delete();
        await claim(TEST_TENANT_ID, OWN, { kind: "subdomain", is_primary: true, tls_status: "active" });
        return async () => {
            setDomainProbeAdapters(offline);
            await admin().from("tenant_domains").where("kind", "custom").orWhere("domain", OWN).delete();
            await admin().from("tenants").where("slug", "like", "dom-%").delete();
        };
    });

    test("signed out 401, staff 403, an admin reads the Raayti address", async ({ client, assert }) => {
        (await client.get(ENDPOINT)).assertStatus(401);
        (await client.get(ENDPOINT).loginAs(await member("staff"))).assertStatus(403);
        (
            await client
                .post(ENDPOINT)
                .json({ domain: "a.example.com" })
                .loginAs(await member("staff"))
        ).assertStatus(403);
        const res = await client.get(ENDPOINT).loginAs(await member());
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const domains = res.body().data.domains as DomainBody[];
        assert.lengthOf(domains, 1);
        assert.deepInclude(domains[0], { kind: "subdomain", state: "connected", is_main: true, record: null });
    });

    test("a pasted address is connected, checked, made main and removed", async ({ client, assert }) => {
        const user = await member();
        setDomainProbeAdapters(network([]));
        const added = await client.post(ENDPOINT).json({ domain: " https://Example.com/fa?x=1 " }).loginAs(user);
        added.assertStatus(201);
        added.assertAgainstApiSpec();
        const row = (added.body().data.domains as DomainBody[])[1]!;
        assert.deepInclude(row, { domain: "example.com", state: "dns", is_main: false });
        assert.deepEqual(row.record, { type: "A", name: "@", value: SERVER });

        (await client.post(`${ENDPOINT}/${row.id}/main`).loginAs(user)).assertStatus(409);
        const waiting = await client.post(`${ENDPOINT}/${row.id}/check`).loginAs(user);
        assert.equal(waiting.body().data.domains[1].state, "dns");

        setDomainProbeAdapters(network(["example.com"]));
        const live = await client.post(`${ENDPOINT}/${row.id}/check`).loginAs(user);
        live.assertStatus(200);
        live.assertAgainstApiSpec();
        assert.deepInclude(live.body().data.domains[1], { state: "connected", is_main: true });
        assert.isFalse(live.body().data.domains[0].is_main);

        await client.post(ENDPOINT).json({ domain: "www.example.com" }).loginAs(user);
        setDomainProbeAdapters(network(["example.com", "www.example.com"]));
        const www = (await client.get(ENDPOINT).loginAs(user)).body().data.domains[2] as DomainBody;
        assert.equal(www.record?.type, "CNAME");
        assert.equal(www.record?.name, "www");
        await client.post(`${ENDPOINT}/${www.id}/check`).loginAs(user);
        const main = await client.post(`${ENDPOINT}/${www.id}/main`).loginAs(user);
        main.assertStatus(200);
        assert.deepEqual(
            (main.body().data.domains as DomainBody[]).map((d) => d.is_main),
            [false, false, true],
        );
        const target = (main.body().data.domains as DomainBody[])[2]!.record!.value;
        assert.notEqual(target, "www.example.com", "a custom main domain never becomes the CNAME target");

        const removed = await client.delete(`${ENDPOINT}/${www.id}`).loginAs(user);
        removed.assertStatus(200);
        assert.lengthOf(removed.body().data.domains, 2);
        const audit = await db.from("admin_audit_log").where("entity_kind", "domain").orderBy("id").select("action");
        assert.deepEqual(
            audit.map((entry) => entry.action),
            ["domain.attach", "domain.attach", "domain.main", "domain.detach"],
        );
    });

    test("the Raayti address and another shop's domain cannot be touched", async ({ client }) => {
        const user = await member();
        const own = await admin().from("tenant_domains").where("domain", OWN).firstOrFail();
        (await client.delete(`${ENDPOINT}/${own.id}`).loginAs(user)).assertStatus(404);
        const other = await otherShop();
        const theirs = await claim(other, "theirs.example.com");
        (await client.delete(`${ENDPOINT}/${theirs}`).loginAs(user)).assertStatus(404);
        (await client.post(`${ENDPOINT}/${theirs}/check`).loginAs(user)).assertStatus(404);
        (await client.post(`${ENDPOINT}/${theirs}/main`).loginAs(user)).assertStatus(404);
    });

    test("{domain} answers {code}")
        .with([
            { domain: "not a domain", status: 422, code: "E_DOMAIN_INVALID" },
            { domain: "localhost", status: 422, code: "E_DOMAIN_INVALID" },
            { domain: "10.0.0.1", status: 422, code: "E_DOMAIN_INVALID" },
            { domain: "api.raayti.com", status: 422, code: "E_DOMAIN_RESERVED" },
            { domain: "someone.raayti.com", status: 422, code: "E_DOMAIN_RESERVED" },
        ])
        .run(async ({ client, assert }, { domain, status, code }) => {
            const res = await client
                .post(ENDPOINT)
                .json({ domain })
                .loginAs(await member());
            res.assertStatus(status);
            assert.equal(res.body().errors[0].code, code);
        });

    test("an idle claim of another shop gives way, a working one does not", async ({ client, assert }) => {
        const user = await member();
        const other = await otherShop();
        await claim(other, "idle.example.com");
        await claim(other, "live.example.com", { tls_status: "active", verified_at: new Date() });
        await claim(other, "pointed.example.com");
        setDomainProbeAdapters(network(["pointed.example.com"]));
        (await client.post(ENDPOINT).json({ domain: "idle.example.com" }).loginAs(user)).assertStatus(201);
        const rows = await admin().from("tenant_domains").where("domain", "idle.example.com");
        assert.deepEqual(
            rows.map((row) => Number(row.tenant_id)),
            [TEST_TENANT_ID],
        );
        for (const domain of ["live.example.com", "pointed.example.com"]) {
            const res = await client.post(ENDPOINT).json({ domain }).loginAs(user);
            res.assertStatus(409);
            assert.equal(res.body().errors[0].code, "E_DOMAIN_TAKEN");
        }
        const again = await client.post(ENDPOINT).json({ domain: "idle.example.com" }).loginAs(user);
        assert.equal(again.body().errors[0].code, "E_DOMAIN_ADDED");
    });

    test("a shop holds five custom domains at most", async ({ client, assert }) => {
        const user = await member();
        for (let n = 1; n <= 5; n += 1) {
            (
                await client
                    .post(ENDPOINT)
                    .json({ domain: `d${n}.example.com` })
                    .loginAs(user)
            ).assertStatus(201);
        }
        const res = await client.post(ENDPOINT).json({ domain: "d6.example.com" }).loginAs(user);
        res.assertStatus(422);
        assert.equal(res.body().errors[0].code, "E_DOMAIN_LIMIT");
    });

    test("the frequent check takes only domains that are new and not working", async ({ assert }) => {
        const waiting = await claim(TEST_TENANT_ID, "waiting.example.com");
        await claim(TEST_TENANT_ID, "works.example.com", { tls_status: "active", verified_at: new Date() });
        await claim(TEST_TENANT_ID, "given-up.example.com", { created_at: new Date(Date.now() - 30 * 86_400_000) });
        setDomainProbeAdapters(network(["waiting.example.com"]));
        const { probed } = await new DomainProbeService().recheckAll(new Date(), { waitingOnly: true });
        assert.equal(probed, 1);
        const row = await admin().from("tenant_domains").where("id", waiting).firstOrFail();
        assert.equal(row.tls_status, "active");
        assert.isNotNull(row.verified_at);
    });

    test("input and records", ({ assert }) => {
        assert.equal(normalizeDomainInput("HTTP://WWW.Shop.ir:443/a"), "www.shop.ir");
        assert.equal(normalizeDomainInput("فروشگاه.ایران"), "xn--mgbtj4c7ad63e.xn--mgba3a4f16a");
        assert.deepEqual(recordFor("shop.co.ir", "t.raayti.com", SERVER), { type: "A", name: "@", value: SERVER });
        assert.deepEqual(recordFor("www.shop.co.ir", "t.raayti.com", null), {
            type: "CNAME",
            name: "www",
            value: "t.raayti.com",
        });
        assert.deepEqual(recordFor("a.b.shop.com", "t.raayti.com", null), { type: "CNAME", name: "a.b", value: "t.raayti.com" });
    });
});

async function otherShop(): Promise<number> {
    const { id: _id, uuid: _uuid, ...base } = await admin().from("tenants").where("id", TEST_TENANT_ID).firstOrFail();
    const [row] = await admin()
        .table("tenants")
        .insert({ ...base, attributes: "{}", slug: `dom-${Date.now()}`, name: "Other" })
        .returning("id");
    return Number(row.id);
}

async function claim(tenantId: number, domain: string, extra: Record<string, unknown> = {}): Promise<number> {
    const [row] = await admin()
        .table("tenant_domains")
        .insert({
            tenant_id: tenantId,
            domain,
            kind: "custom",
            is_primary: false,
            tls_status: "pending",
            created_at: new Date(),
            updated_at: new Date(),
            ...extra,
        })
        .returning("id");
    return Number(row.id);
}
