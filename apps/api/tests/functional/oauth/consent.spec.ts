import { test } from "@japa/runner";

import { impersonationAbilities } from "#services/auth/impersonation";
import { createMember, staffBearer } from "#tests/helpers/members";
import {
    admin,
    approve,
    codeFrom,
    ISSUER,
    LOOPBACK,
    pkce,
    reauthFor,
    resetOAuth,
    securityEvents,
    seedClient,
    startAuthorization,
} from "#tests/helpers/oauth";
import { dropStaffShops, ensureShop, joinShop, STAFF_SHOPS } from "#tests/helpers/staff";
import { auditCount } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const REQUESTS = "/api/v1/staff/oauth/requests";

test.group("oauth / consent read and deny", (group) => {
    group.each.setup(async () => {
        await resetOAuth();
        await dropStaffShops();
        return () => dropStaffShops();
    });

    test("401 without a token, 404 for an unknown request, refused to a console impersonation token", async ({ client }) => {
        (await client.get(`${REQUESTS}/mar_${"a".repeat(32)}`)).assertStatus(401);
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        const res = await client.get(`${REQUESTS}/mar_${"a".repeat(32)}`).bearerToken(await staffBearer(owner));
        res.assertStatus(404);
        res.assertAgainstApiSpec();
        const app = await seedClient({ verified: true });
        const requestId = await startAuthorization(client, app, { challenge: pkce().challenge });
        const impersonated = await staffBearer(owner, impersonationAbilities(1, TEST_TENANT_ID));
        (await client.get(`${REQUESTS}/${requestId}`).bearerToken(impersonated)).assertStatus(403);
    });

    test("shows the app and every active shop with the most access the member may grant", async ({ client, assert }) => {
        const owner = await createMember({ email: "member@consent.test", role: "staff" });
        await ensureShop(STAFF_SHOPS.a);
        await joinShop("member@consent.test", STAFF_SHOPS.a.id, "owner");
        await ensureShop(STAFF_SHOPS.b, "archived");
        await joinShop("member@consent.test", STAFF_SHOPS.b.id, "owner");
        await admin().table("ai_policies").insert({ tenant_id: STAFF_SHOPS.a.id, enabled: false });

        const app = await seedClient({ verified: true, name: "Shop Helper" });
        const requestId = await startAuthorization(client, app, { challenge: pkce().challenge });
        const res = await client.get(`${REQUESTS}/${requestId}`).bearerToken(await staffBearer(owner));
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.id, requestId);
        assert.equal(data.requested_access, "read_write");
        assert.deepEqual(data.client.warnings, []);
        const bySlug: Record<string, { max_access: string }> = Object.fromEntries(
            (data.shops as Array<{ slug: string; max_access: string }>).map((shop) => [shop.slug, shop]),
        );
        assert.notProperty(bySlug, STAFF_SHOPS.b.slug, "an archived shop is not offered");
        const testShop = (data.shops as Array<{ slug: string; role: string; max_access: string; ai_enabled: boolean }>).find(
            (shop) => shop.role === "staff",
        )!;
        assert.equal(testShop.max_access, "read", "a shop with no policy row gives staff read");
        assert.isTrue(testShop.ai_enabled);
        assert.equal(bySlug[STAFF_SHOPS.a.slug]!.max_access, "none", "AI off in that shop");
        assert.equal(res.header("cache-control"), "no-store");
    });

    test("an unverified loopback app shows its redirect host and warnings", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        const app = await seedClient({ verified: false, name: "Shop Helper" });
        const requestId = await startAuthorization(client, app, {
            challenge: pkce().challenge,
            redirectUri: "http://127.0.0.1:50111/callback",
        });
        const data = (await client.get(`${REQUESTS}/${requestId}`).bearerToken(await staffBearer(owner))).body().data;
        assert.equal(data.client.redirect_host, "127.0.0.1");
        assert.deepEqual(data.client.warnings, ["unverified_client", "loopback_only", "new_client"]);
        assert.isNull(data.client.logo_uri);
        assert.isTrue(data.shops[0].reauth_for_read_write);
    });

    test("deny answers access_denied with state and iss, once", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        const bearer = await staffBearer(owner);
        const app = await seedClient({ verified: true });
        const requestId = await startAuthorization(client, app, { challenge: pkce().challenge, state: "keep-me" });
        const res = await client.post(`${REQUESTS}/${requestId}/deny`).bearerToken(bearer);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const url = new URL(res.body().data.redirect_to);
        assert.equal(url.origin + url.pathname, LOOPBACK);
        assert.equal(url.searchParams.get("error"), "access_denied");
        assert.equal(url.searchParams.get("state"), "keep-me");
        assert.equal(url.searchParams.get("iss"), ISSUER);
        assert.lengthOf(await securityEvents("consent_denied"), 1);

        (await client.post(`${REQUESTS}/${requestId}/deny`).bearerToken(bearer)).assertStatus(409);
        (await client.get(`${REQUESTS}/${requestId}`).bearerToken(bearer)).assertStatus(409);
        (await approve(client, bearer, { request_id: requestId, access: "read" })).assertStatus(409);
    });

    test("an expired request answers 410", async ({ client }) => {
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        const app = await seedClient({ verified: true });
        const requestId = await startAuthorization(client, app, { challenge: pkce().challenge });
        await admin()
            .from("oauth_authorization_requests")
            .where("public_id", requestId)
            .update({ expires_at: new Date(Date.now() - 1000) });
        (await client.get(`${REQUESTS}/${requestId}`).bearerToken(await staffBearer(owner))).assertStatus(410);
    });
});

test.group("oauth / consent approve", (group) => {
    group.each.setup(() => resetOAuth());

    test("401 without a token, 403 under impersonation", async ({ client }) => {
        (await client.post("/api/v1/admin/ai/authorizations").json({ request_id: "mar_x", access: "read" })).assertStatus(401);
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        const impersonated = await staffBearer(owner, impersonationAbilities(1, TEST_TENANT_ID));
        (await approve(client, impersonated, { request_id: "mar_x", access: "read" })).assertStatus(403);
    });

    test("access is capped at what the app asked for", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        const app = await seedClient({ verified: true });
        const requestId = await startAuthorization(client, app, { challenge: pkce().challenge, scope: "shop:read" });
        const res = await approve(client, await staffBearer(owner), { request_id: requestId, access: "read_write" });
        res.assertStatus(403);
        res.assertAgainstApiSpec();
        assert.equal(res.body().errors[0].code, "E_AI_ACCESS_ABOVE_REQUEST");
        assert.equal(Number((await admin().from("oauth_grants").count("* as n").first())!.n), 0);
    });

    test("read-write on an unverified app needs a re-auth bound to this request", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        const bearer = await staffBearer(owner);
        const app = await seedClient({ verified: false });
        const requestId = await startAuthorization(client, app, { challenge: pkce().challenge });

        const without = await approve(client, bearer, { request_id: requestId, access: "read_write" });
        without.assertStatus(403);
        assert.equal(without.body().errors[0].code, "E_REAUTH_REQUIRED");

        const otherPurpose = await reauthFor(client, bearer, "ai.token");
        const wrong = await approve(client, bearer, { request_id: requestId, access: "read_write", reauth_token: otherPurpose });
        assert.equal(wrong.body().errors[0].code, "E_REAUTH_REQUIRED");

        const proof = await reauthFor(client, bearer, `ai.consent:${requestId}`);
        const ok = await approve(client, bearer, { request_id: requestId, access: "read_write", reauth_token: proof });
        ok.assertStatus(200);
        assert.match(codeFrom(ok.body().data.redirect_to), /^mac_/);
        const grant = await admin().from("oauth_grants").firstOrFail();
        assert.equal(grant.access, "read_write");
        assert.equal(await auditCount(TEST_TENANT_ID, "ai.connection_created"), 1);
    });

    test("read on an unverified app needs no re-auth; a verified app needs none for read-write", async ({ client }) => {
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        const bearer = await staffBearer(owner);
        const unverified = await seedClient({ verified: false });
        (
            await approve(client, bearer, {
                request_id: await startAuthorization(client, unverified, { challenge: pkce().challenge }),
                access: "read",
            })
        ).assertStatus(200);
        const verified = await seedClient({ verified: true });
        (
            await approve(client, bearer, {
                request_id: await startAuthorization(client, verified, { challenge: pkce().challenge }),
                access: "read_write",
            })
        ).assertStatus(200);
    });

    test("staff: read by default, never read-write, never unverified apps under owners_admins", async ({ client, assert }) => {
        await createMember({ email: "owner@consent.test", role: "owner" });
        const staff = await createMember({ email: "staff@consent.test", role: "staff" });
        const bearer = await staffBearer(staff);
        const verified = await seedClient({ verified: true });
        const rw = await approve(client, bearer, {
            request_id: await startAuthorization(client, verified, { challenge: pkce().challenge }),
            access: "read_write",
        });
        rw.assertStatus(403);
        assert.equal(rw.body().errors[0].code, "E_AI_STAFF_ACCESS");
        (
            await approve(client, bearer, {
                request_id: await startAuthorization(client, verified, { challenge: pkce().challenge }),
                access: "read",
            })
        ).assertStatus(200);
        const unverified = await seedClient({ verified: false });
        const refused = await approve(client, bearer, {
            request_id: await startAuthorization(client, unverified, { challenge: pkce().challenge }),
            access: "read",
        });
        assert.equal(refused.body().errors[0].code, "E_AI_UNVERIFIED_CLIENT");
    });

    test("AI off refuses every consent", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        await admin().table("ai_policies").insert({ tenant_id: TEST_TENANT_ID, enabled: false });
        const app = await seedClient({ verified: true });
        const res = await approve(client, await staffBearer(owner), {
            request_id: await startAuthorization(client, app, { challenge: pkce().challenge }),
            access: "read",
        });
        assert.equal(res.body().errors[0].code, "E_AI_DISABLED");
    });

    test("approving the same app again supersedes the member's live connection", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        const bearer = await staffBearer(owner);
        const app = await seedClient({ verified: true });
        (
            await approve(client, bearer, {
                request_id: await startAuthorization(client, app, { challenge: pkce().challenge }),
                access: "read",
            })
        ).assertStatus(200);
        (
            await approve(client, bearer, {
                request_id: await startAuthorization(client, app, { challenge: pkce().challenge }),
                access: "read",
            })
        ).assertStatus(200);
        const grants = await admin().from("oauth_grants").orderBy("id");
        assert.lengthOf(grants, 2);
        assert.equal(grants[0].revoke_reason, "superseded");
        assert.isNull(grants[1].revoked_at);
    });

    test("a new connection rings the owners' and admins' bell", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@consent.test", role: "owner" });
        const staff = await createMember({ email: "staff@consent.test", role: "staff" });
        const app = await seedClient({ verified: true });
        (
            await approve(client, await staffBearer(staff), {
                request_id: await startAuthorization(client, app, { challenge: pkce().challenge }),
                access: "read",
            })
        ).assertStatus(200);
        const bells = await admin()
            .from("admin_notifications")
            .where("tenant_id", TEST_TENANT_ID)
            .where("title_key", "notifications.ai_connected.title");
        assert.deepEqual(
            bells.map((row) => Number(row.user_id)),
            [Number(owner.id)],
        );
    });
});
