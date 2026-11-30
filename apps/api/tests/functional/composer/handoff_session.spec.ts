import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { hashToken } from "#services/composer/tokens";
import { adminUrlFor } from "#services/platform/admin_url";
import {
    OTHER_TENANT_SLUG,
    adminOrigin,
    auditCount,
    createOwner,
    createCustomer,
    dropOtherTenant,
    ensureOtherTenant,
    mintToken,
    startSession,
    tab,
    useTemplate,
} from "#tests/helpers/composer";

function errorCode(body: unknown): string | undefined {
    return (body as { errors?: Array<{ code?: string }> }).errors?.[0]?.code;
}

test.group("Composer handoff (admin → shop)", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
    });

    test("requires an authenticated owner: anonymous 401, a customer token 403", async ({ client }) => {
        (await client.post("/api/v1/admin/composer/handoff").json({})).assertStatus(401);
        const shopper = await createCustomer();
        (await client.post("/api/v1/admin/composer/handoff").withGuard("api").loginAs(shopper).json({})).assertStatus(403);
    });

    test("an owner of another shop is refused (403)", async ({ client }) => {
        await ensureOtherTenant();
        const owner = await createOwner();
        const res = await client
            .post("/api/v1/admin/composer/handoff")
            .header("X-Calibra-Tenant", OTHER_TENANT_SLUG)
            .withGuard("api")
            .loginAs(owner)
            .json({});
        res.assertStatus(403);
        await dropOtherTenant();
    });

    test("the owner mints a one-time start URL on the shop domain, audited", async ({ client, assert }) => {
        const owner = await createOwner();
        const res = await client.post("/api/v1/admin/composer/handoff").withGuard("api").loginAs(owner).json({ page: "product" });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const body = res.body() as { data: { start_url: string; expires_at: string } };
        assert.match(body.data.start_url, /\/__editor\/start\?t=cht_[A-Za-z0-9_-]{43}$/);
        const seconds = DateTime.fromISO(body.data.expires_at).diffNow("seconds").seconds;
        assert.isAbove(seconds, 50);
        assert.isAtMost(seconds, 61);
        assert.equal(await auditCount("composer.handoff.mint"), 1);
        const row = await db.from("composer_handoff_tokens").first();
        assert.equal(row.page, "product");
        assert.notInclude(JSON.stringify(row), new URL(body.data.start_url).searchParams.get("t")!);
    });

    test("every owner of the shop can mint (a shop may have several)", async ({ client }) => {
        await createOwner({ name: "First" });
        const second = await createOwner({ name: "Second" });
        (await client.post("/api/v1/admin/composer/handoff").withGuard("api").loginAs(second).json({})).assertStatus(201);
    });

    test("a template without a Composer manifest is refused", async ({ client }) => {
        await useTemplate("default");
        const owner = await createOwner();
        const res = await client.post("/api/v1/admin/composer/handoff").withGuard("api").loginAs(owner).json({});
        res.assertStatus(409);
        res.assertBodyContains({ errors: [{ code: "E_COMPOSER_NOT_COMPOSABLE" }] });
    });

    test("is rate limited per admin", async ({ client }) => {
        const owner = await createOwner();
        for (let i = 0; i < 10; i += 1) {
            (await client.post("/api/v1/admin/composer/handoff").withGuard("api").loginAs(owner).json({})).assertStatus(201);
        }
        (await client.post("/api/v1/admin/composer/handoff").withGuard("api").loginAs(owner).json({})).assertStatus(429);
    });
});

test.group("Composer token exchange", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await ensureOtherTenant();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
        await dropOtherTenant();
    });

    test("a valid token starts a session once; reuse is refused", async ({ client, assert }) => {
        const owner = await createOwner({ name: "Mina" });
        const token = await mintToken(client, owner);
        const res = await client.post("/api/v1/composer/sessions").json({ token, origin: await adminOrigin() });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const body = res.body() as { data: { session_token: string; user: Record<string, unknown> } };
        assert.match(body.data.session_token, /^ces_/);
        assert.deepEqual(body.data.user, { id: Number(owner.id), name: "Mina" });
        assert.equal(res.header("cache-control"), "no-store");
        assert.equal(await auditCount("composer.session.start"), 1);

        const again = await client.post("/api/v1/composer/sessions").json({ token, origin: await adminOrigin() });
        again.assertStatus(410);
        assert.equal(errorCode(again.body()), "E_COMPOSER_HANDOFF_EXPIRED");
    });

    test("an expired token (61 seconds) is refused", async ({ client }) => {
        const owner = await createOwner();
        const token = await mintToken(client, owner);
        await db.from("composer_handoff_tokens").update({ expires_at: DateTime.utc().minus({ seconds: 1 }).toSQL() });
        const res = await client.post("/api/v1/composer/sessions").json({ token, origin: await adminOrigin() });
        res.assertStatus(410);
    });

    test("an unknown or malformed token is 404", async ({ client }) => {
        (
            await client.post("/api/v1/composer/sessions").json({ token: `cht_${"a".repeat(43)}`, origin: await adminOrigin() })
        ).assertStatus(404);
        (await client.post("/api/v1/composer/sessions").json({ token: "nope", origin: await adminOrigin() })).assertStatus(404);
    });

    test("a token minted for another shop is unknown at this shop's host", async ({ client }) => {
        const owner = await createOwner();
        const token = await mintToken(client, owner);
        const res = await client
            .post("/api/v1/composer/sessions")
            .header("X-Calibra-Tenant", OTHER_TENANT_SLUG)
            .json({ token, origin: adminUrlFor(OTHER_TENANT_SLUG) });
        res.assertStatus(404);
        /** …and still unused for its own shop. */
        (await client.post("/api/v1/composer/sessions").json({ token, origin: await adminOrigin() })).assertStatus(201);
    });

    test("an owner demoted between mint and exchange is refused", async ({ client }) => {
        const owner = await createOwner();
        const token = await mintToken(client, owner);
        await db.from("users").where("id", Number(owner.id)).update({ role: "customer" });
        (await client.post("/api/v1/composer/sessions").json({ token, origin: await adminOrigin() })).assertStatus(403);
    });

    test("the start request must come from this shop's admin origin; a forwarded link spends nothing", async ({
        client,
        assert,
    }) => {
        const owner = await createOwner();
        const token = await mintToken(client, owner);
        for (const origin of ["https://evil.example", "null", adminUrlFor(OTHER_TENANT_SLUG), "not a url"]) {
            const res = await client.post("/api/v1/composer/sessions").json({ token, origin });
            res.assertStatus(403);
            assert.equal(errorCode(res.body()), "E_COMPOSER_HANDOFF_ORIGIN");
        }
        (await client.post("/api/v1/composer/sessions").json({ token })).assertStatus(422);
        assert.equal(await auditCount("composer.session.start"), 0);
        (await client.post("/api/v1/composer/sessions").json({ token, origin: await adminOrigin() })).assertStatus(201);
    });

    test("the exchange is rate limited per IP", async ({ client }) => {
        for (let i = 0; i < 10; i += 1)
            await client.post("/api/v1/composer/sessions").json({ token: "x", origin: await adminOrigin() });
        (await client.post("/api/v1/composer/sessions").json({ token: "x", origin: await adminOrigin() })).assertStatus(429);
    });
});

test.group("Composer editor sessions", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await ensureOtherTenant();
        await useTemplate("bazaar");
    });
    group.teardown(async () => {
        await useTemplate("default");
        await dropOtherTenant();
    });

    test("a missing or garbage session header is 401", async ({ client }) => {
        (await client.get("/api/v1/composer/design")).assertStatus(401);
        (await client.get("/api/v1/composer/design").header("X-Calibra-Editor", `ces_${"z".repeat(43)}`)).assertStatus(401);
    });

    test("GET /session describes the editor; DELETE ends it", async ({ client, assert }) => {
        const owner = await createOwner({ name: "Sara" });
        const editor = tab(client, await startSession(client, owner));
        const res = await editor.get("/api/v1/composer/session");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal((res.body() as { data: { user: { name: string } } }).data.user.name, "Sara");
        (await editor.delete("/api/v1/composer/session")).assertStatus(204);
        assert.equal(await auditCount("composer.session.end"), 1);
        (await editor.get("/api/v1/composer/session")).assertStatus(401);
    });

    test("idle and absolute expiry end the session", async ({ client }) => {
        const owner = await createOwner();
        const session = await startSession(client, owner);
        const editor = tab(client, session);
        await db.from("composer_sessions").update({ idle_expires_at: DateTime.utc().minus({ seconds: 1 }).toSQL() });
        (await editor.get("/api/v1/composer/session")).assertStatus(401);

        const raw = await startSession(client, owner);
        const second = tab(client, raw);
        (await second.get("/api/v1/composer/session")).assertStatus(200);
        await db
            .from("composer_sessions")
            .where("token_hash", hashToken(raw))
            .update({ absolute_expires_at: DateTime.utc().minus({ seconds: 1 }).toSQL() });
        (await second.get("/api/v1/composer/session")).assertStatus(401);
    });

    test("a session is bound to its shop", async ({ client }) => {
        const owner = await createOwner();
        const editor = tab(client, await startSession(client, owner));
        (await editor.get("/api/v1/composer/session").header("X-Calibra-Tenant", OTHER_TENANT_SLUG)).assertStatus(401);
    });

    test("an owner demoted to customer mid-session is 403 and the session dies", async ({ client, assert }) => {
        const owner = await createOwner();
        const editor = tab(client, await startSession(client, owner));
        (await editor.get("/api/v1/composer/session")).assertStatus(200);
        await db.from("users").where("id", Number(owner.id)).update({ role: "customer" });
        (await editor.get("/api/v1/composer/session")).assertStatus(403);
        const row = await db.from("composer_sessions").first();
        assert.equal(row.revoked_reason, "user_disabled");
        await db.from("users").where("id", Number(owner.id)).update({ role: "admin" });
        (await editor.get("/api/v1/composer/session")).assertStatus(401);
    });

    test("an owner removed mid-session loses the session with the account", async ({ client, assert }) => {
        await createOwner({ name: "Keeps" });
        const owner = await createOwner();
        const editor = tab(client, await startSession(client, owner));
        await db.connection("postgres_admin").from("users").where("id", Number(owner.id)).delete();
        (await editor.get("/api/v1/composer/session")).assertStatus(401);
        assert.equal(Number((await db.from("composer_sessions").count("* as n").first()).n), 0);
    });
});
