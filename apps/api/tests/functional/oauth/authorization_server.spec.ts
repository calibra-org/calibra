import { test } from "@japa/runner";

import { createMember, staffBearer } from "#tests/helpers/members";
import {
    ADMIN_ORIGIN,
    admin,
    approve,
    authorizeRaw,
    codeFrom,
    grantRow,
    ISSUER,
    LOOPBACK,
    pkce,
    reauthFor,
    resetOAuth,
    RESOURCE,
    securityEvents,
    seedClient,
    startAuthorization,
    token,
} from "#tests/helpers/oauth";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/** Runs authorize → approve (as `bearer`) → code exchange; answers the code, tokens and grant id. */
async function connect(
    client: Parameters<typeof authorizeRaw>[0],
    bearer: string,
    opts: { verified?: boolean; access?: "read" | "read_write"; scope?: string; reauth?: boolean } = {},
) {
    const app = await seedClient({ verified: opts.verified ?? true, name: "Shop Helper" });
    const { verifier, challenge } = pkce();
    const requestId = await startAuthorization(client, app, { challenge, scope: opts.scope });
    const body: Record<string, unknown> = { request_id: requestId, access: opts.access ?? "read" };
    if (opts.reauth) body.reauth_token = await reauthFor(client, bearer, `ai.consent:${requestId}`);
    const approved = await approve(client, bearer, body);
    approved.assertStatus(200);
    const code = codeFrom(approved.body().data.redirect_to);
    const exchanged = await token(client, {
        grant_type: "authorization_code",
        code,
        redirect_uri: LOOPBACK,
        client_id: app.clientId,
        code_verifier: verifier,
        resource: RESOURCE,
    });
    exchanged.assertStatus(200);
    const grant = await admin().from("oauth_grants").orderBy("id", "desc").firstOrFail();
    return { app, code, verifier, tokens: exchanged.body(), grantId: Number(grant.id), requestId };
}

test.group("oauth / metadata", (group) => {
    group.each.setup(() => resetOAuth());

    test("answers RFC 8414 metadata with S256 only and the registration endpoint while DCR is on", async ({ client, assert }) => {
        const res = await client.get("/api/v1/oauth/metadata");
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const body = res.body();
        assert.equal(body.issuer, ISSUER);
        assert.deepEqual(body.code_challenge_methods_supported, ["S256"]);
        assert.isTrue(body.authorization_response_iss_parameter_supported);
        assert.isString(body.registration_endpoint);
        assert.include(String(res.header("cache-control")), "max-age=3600");
    });
});

test.group("oauth / authorize", (group) => {
    group.each.setup(() => resetOAuth());

    test("PKCE S256 is required", async ({ client, assert }) => {
        const app = await seedClient();
        const base = { response_type: "code", client_id: app.clientId, redirect_uri: LOOPBACK, state: "s1", resource: RESOURCE };
        for (const extra of [
            {},
            { code_challenge: pkce().challenge, code_challenge_method: "plain" },
            { code_challenge: "short", code_challenge_method: "S256" },
        ]) {
            const res = await authorizeRaw(client, { ...base, ...extra });
            res.assertStatus(302);
            const location = new URL(String(res.header("location")));
            assert.equal(location.origin + location.pathname, LOOPBACK);
            assert.equal(location.searchParams.get("error"), "invalid_request");
            assert.equal(location.searchParams.get("state"), "s1");
            assert.equal(location.searchParams.get("iss"), ISSUER);
        }
        assert.equal(Number((await admin().from("oauth_authorization_requests").count("* as n").first())!.n), 0);
    });

    test("the redirect URI must be registered (exact, loopback any port); errors stay on the consent page", async ({
        client,
        assert,
    }) => {
        const app = await seedClient({ redirectUris: ["https://app.example/cb", LOOPBACK] });
        const { challenge } = pkce();
        const query = (redirect: string) => ({
            response_type: "code",
            client_id: app.clientId,
            redirect_uri: redirect,
            code_challenge: challenge,
            code_challenge_method: "S256",
        });
        for (const bad of [
            "https://app.example/cb/extra",
            "https://evil.example/cb",
            "javascript:alert(1)",
            "http://127.0.0.1:5000/other",
        ]) {
            const res = await authorizeRaw(client, query(bad));
            res.assertStatus(302);
            assert.equal(res.header("location"), `${ADMIN_ORIGIN}/oauth/consent?error=invalid_redirect_uri`, bad);
        }
        const loopback = await authorizeRaw(client, query("http://127.0.0.1:49152/callback"));
        assert.match(String(loopback.header("location")), /\/oauth\/consent\?request=mar_/);
        const exact = await authorizeRaw(client, query("https://app.example/cb"));
        assert.match(String(exact.header("location")), /\/oauth\/consent\?request=mar_/);
    });

    test("unknown and blocked clients, and an unverified app using a protected name, end on the consent page", async ({
        client,
        assert,
    }) => {
        const { challenge } = pkce();
        const query = (clientId: string) => ({
            response_type: "code",
            client_id: clientId,
            redirect_uri: LOOPBACK,
            code_challenge: challenge,
            code_challenge_method: "S256",
        });
        const blocked = await seedClient({ blocked: true });
        const impostor = await seedClient({ name: "Claude Desktop" });
        const trusted = await seedClient({ name: "Claude", verified: true });
        assert.equal(
            (await authorizeRaw(client, query("mcl_unknown"))).header("location"),
            `${ADMIN_ORIGIN}/oauth/consent?error=invalid_client`,
        );
        assert.equal(
            (await authorizeRaw(client, query(blocked.clientId))).header("location"),
            `${ADMIN_ORIGIN}/oauth/consent?error=client_blocked`,
        );
        assert.equal(
            (await authorizeRaw(client, query(impostor.clientId))).header("location"),
            `${ADMIN_ORIGIN}/oauth/consent?error=impersonation_suspected`,
        );
        assert.match(String((await authorizeRaw(client, query(trusted.clientId))).header("location")), /request=mar_/);
    });

    test("the resource must be this server's MCP endpoint", async ({ client, assert }) => {
        const app = await seedClient();
        const res = await authorizeRaw(client, {
            response_type: "code",
            client_id: app.clientId,
            redirect_uri: LOOPBACK,
            code_challenge: pkce().challenge,
            code_challenge_method: "S256",
            resource: "https://other.example/mcp",
            state: "s2",
        });
        const location = new URL(String(res.header("location")));
        assert.equal(location.searchParams.get("error"), "invalid_target");
        assert.equal(location.searchParams.get("state"), "s2");
    });
});

test.group("oauth / code exchange", (group) => {
    group.each.setup(() => resetOAuth());

    test("issues a token pair once; resource, verifier, redirect and client are bound", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@oauth.test", role: "owner" });
        const bearer = await staffBearer(owner);
        const app = await seedClient({ verified: true });
        const { verifier, challenge } = pkce();
        const requestId = await startAuthorization(client, app, { challenge, scope: "shop:read" });
        const approved = await approve(client, bearer, { request_id: requestId, access: "read" });
        approved.assertStatus(200);
        approved.assertAgainstApiSpec();
        const redirect = new URL(approved.body().data.redirect_to);
        assert.equal(redirect.searchParams.get("state"), "st-1");
        assert.equal(redirect.searchParams.get("iss"), ISSUER);
        const code = codeFrom(approved.body().data.redirect_to);
        const form = {
            grant_type: "authorization_code",
            code,
            redirect_uri: LOOPBACK,
            client_id: app.clientId,
            code_verifier: verifier,
        };

        const wrongResource = await token(client, { ...form, resource: "https://other.example/mcp" });
        wrongResource.assertStatus(400);
        assert.equal(wrongResource.body().error, "invalid_target");

        const wrongVerifier = await token(client, { ...form, code_verifier: pkce().verifier });
        wrongVerifier.assertStatus(400);
        assert.equal(wrongVerifier.body().error, "invalid_grant");
    });

    test("a correct exchange answers the pair and the scope of the access granted", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@oauth.test", role: "owner" });
        const { tokens } = await connect(client, await staffBearer(owner), { access: "read" });
        assert.match(tokens.access_token, /^mat_/);
        assert.match(tokens.refresh_token, /^mrt_/);
        assert.equal(tokens.token_type, "Bearer");
        assert.equal(tokens.expires_in, 3600);
        assert.equal(tokens.scope, "shop:read");
    });

    test("the redirect URI and the client must be the ones the code was issued to", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@oauth.test", role: "owner" });
        const bearer = await staffBearer(owner);
        const app = await seedClient({ verified: true });
        const other = await seedClient({ verified: true });
        const { verifier, challenge } = pkce();
        const code = codeFrom(
            (
                await approve(client, bearer, {
                    request_id: await startAuthorization(client, app, { challenge }),
                    access: "read",
                })
            ).body().data.redirect_to,
        );
        const form = {
            grant_type: "authorization_code",
            code,
            redirect_uri: LOOPBACK,
            client_id: app.clientId,
            code_verifier: verifier,
        };
        assert.equal((await token(client, { ...form, redirect_uri: "http://127.0.0.1/other" })).body().error, "invalid_grant");
        assert.equal((await token(client, { ...form, client_id: other.clientId })).body().error, "invalid_grant");
    });

    test("reusing a code kills the grant and records the reuse", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@oauth.test", role: "owner" });
        const { app, code, verifier, grantId, tokens } = await connect(client, await staffBearer(owner));
        const again = await token(client, {
            grant_type: "authorization_code",
            code,
            redirect_uri: LOOPBACK,
            client_id: app.clientId,
            code_verifier: verifier,
        });
        again.assertStatus(400);
        assert.equal(again.body().error, "invalid_grant");
        assert.equal((await grantRow(grantId)).revoke_reason, "code_reuse");
        assert.lengthOf(await securityEvents("code_reuse"), 1);
        const refresh = await token(client, {
            grant_type: "refresh_token",
            refresh_token: tokens.refresh_token,
            client_id: app.clientId,
        });
        assert.equal(refresh.body().error, "invalid_grant", "the tokens it issued are dead too");
    });

    test("unknown grant types and missing fields are RFC 6749 errors", async ({ client, assert }) => {
        const unsupported = await token(client, { grant_type: "password", client_id: "x" });
        unsupported.assertStatus(400);
        assert.equal(unsupported.body().error, "unsupported_grant_type");
        const missing = await token(client, { grant_type: "authorization_code", client_id: "x" });
        assert.equal(missing.body().error, "invalid_request");
        assert.equal(missing.header("cache-control"), "no-store");
    });
});

test.group("oauth / refresh rotation", (group) => {
    group.each.setup(() => resetOAuth());

    test("rotates; a reuse inside the grace window is refused without revoking", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@oauth.test", role: "owner" });
        const { app, tokens, grantId } = await connect(client, await staffBearer(owner));
        const rotated = await token(client, {
            grant_type: "refresh_token",
            refresh_token: tokens.refresh_token,
            client_id: app.clientId,
            resource: RESOURCE,
        });
        rotated.assertStatus(200);
        rotated.assertAgainstApiSpec();
        assert.notEqual(rotated.body().refresh_token, tokens.refresh_token);

        const replay = await token(client, {
            grant_type: "refresh_token",
            refresh_token: tokens.refresh_token,
            client_id: app.clientId,
        });
        replay.assertStatus(400);
        assert.equal(replay.body().error, "invalid_grant");
        assert.isNull((await grantRow(grantId)).revoked_at, "a same-place retry inside 30 s does not kill the grant");
        assert.lengthOf(await securityEvents("refresh_grace_reuse"), 0);

        const next = await token(client, {
            grant_type: "refresh_token",
            refresh_token: rotated.body().refresh_token,
            client_id: app.clientId,
        });
        next.assertStatus(200);
    });

    test("a reuse inside the grace window from a new place alerts the member", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@oauth.test", role: "owner" });
        const { app, tokens, grantId } = await connect(client, await staffBearer(owner));
        (
            await token(
                client,
                { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: app.clientId },
                { "User-Agent": "first/1" },
            )
        ).assertStatus(200);
        const replay = await token(
            client,
            { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: app.clientId },
            { "User-Agent": "elsewhere/9" },
        );
        replay.assertStatus(400);
        assert.isNull((await grantRow(grantId)).revoked_at);
        assert.lengthOf(await securityEvents("refresh_grace_reuse"), 1);
        const bell = await admin()
            .from("admin_notifications")
            .where("tenant_id", TEST_TENANT_ID)
            .where("user_id", Number(owner.id))
            .where("title_key", "notifications.ai_connection_new_place.title")
            .first();
        assert.isNotNull(bell, "the member was told");
    });

    test("a reuse after the grace window kills the grant", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@oauth.test", role: "owner" });
        const { app, tokens, grantId } = await connect(client, await staffBearer(owner));
        const rotated = await token(client, {
            grant_type: "refresh_token",
            refresh_token: tokens.refresh_token,
            client_id: app.clientId,
        });
        rotated.assertStatus(200);
        await admin()
            .from("oauth_refresh_tokens")
            .whereNotNull("rotated_at")
            .update({ rotated_at: new Date(Date.now() - 60_000) });
        const replay = await token(client, {
            grant_type: "refresh_token",
            refresh_token: tokens.refresh_token,
            client_id: app.clientId,
        });
        replay.assertStatus(400);
        assert.equal((await grantRow(grantId)).revoke_reason, "refresh_reuse");
        assert.lengthOf(await securityEvents("refresh_reuse"), 1);
        const fresh = await token(client, {
            grant_type: "refresh_token",
            refresh_token: rotated.body().refresh_token,
            client_id: app.clientId,
        });
        assert.equal(fresh.body().error, "invalid_grant", "the newest token dies with the grant");
    });

    test("another client cannot use the refresh token", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@oauth.test", role: "owner" });
        const { tokens } = await connect(client, await staffBearer(owner));
        const other = await seedClient();
        const res = await token(client, {
            grant_type: "refresh_token",
            refresh_token: tokens.refresh_token,
            client_id: other.clientId,
        });
        res.assertStatus(401);
        assert.equal(res.body().error, "invalid_client");
    });

    test("a demotion revokes the member's grant and its refresh token stops working", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@oauth.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@oauth.test", role: "admin" });
        const { app, tokens, grantId } = await connect(client, await staffBearer(adminMember));
        (
            await client
                .patch(`/api/v1/admin/team/members/${adminMember.id}`)
                .bearerToken(await staffBearer(owner))
                .json({ role: "staff" })
        ).assertStatus(200);
        assert.equal((await grantRow(grantId)).revoke_reason, "role_changed");
        const res = await token(client, {
            grant_type: "refresh_token",
            refresh_token: tokens.refresh_token,
            client_id: app.clientId,
        });
        assert.equal(res.body().error, "invalid_grant");
    });
});

test.group("oauth / revoke", (group) => {
    group.each.setup(() => resetOAuth());

    test("revoking the refresh token ends the connection; unknown tokens answer 200", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@oauth.test", role: "owner" });
        const { app, tokens, grantId } = await connect(client, await staffBearer(owner));
        const unknown = await client.post("/api/v1/oauth/revoke").form({ token: "mrt_nothing", client_id: app.clientId });
        unknown.assertStatus(200);
        const other = await seedClient();
        (await client.post("/api/v1/oauth/revoke").form({ token: tokens.refresh_token, client_id: other.clientId })).assertStatus(
            200,
        );
        assert.isNull((await grantRow(grantId)).revoked_at, "another client cannot revoke it");
        (await client.post("/api/v1/oauth/revoke").form({ token: tokens.refresh_token, client_id: app.clientId })).assertStatus(
            200,
        );
        assert.equal((await grantRow(grantId)).revoke_reason, "client_revoked");
    });
});

test.group("oauth / dynamic registration", (group) => {
    group.each.setup(() => resetOAuth());

    test("registers a public client and refuses protected names and bad redirects", async ({ client, assert }) => {
        const ok = await client.post("/api/v1/oauth/register").json({ client_name: "Shop Helper", redirect_uris: [LOOPBACK] });
        ok.assertStatus(201);
        ok.assertAgainstApiSpec();
        assert.match(ok.body().client_id, /^mcl_/);
        assert.equal(ok.body().token_endpoint_auth_method, "none");
        assert.lengthOf(await securityEvents("dcr_registered"), 1);

        const protectedName = await client
            .post("/api/v1/oauth/register")
            .json({ client_name: "Claude Connector", redirect_uris: [LOOPBACK] });
        protectedName.assertStatus(400);
        assert.equal(protectedName.body().error, "invalid_client_metadata");

        const badRedirect = await client
            .post("/api/v1/oauth/register")
            .json({ client_name: "Shop Helper", redirect_uris: ["javascript:alert(1)"] });
        badRedirect.assertStatus(400);
        assert.equal(badRedirect.body().error, "invalid_redirect_uri");

        const secret = await client
            .post("/api/v1/oauth/register")
            .json({ client_name: "Shop Helper", redirect_uris: [LOOPBACK], token_endpoint_auth_method: "client_secret_basic" });
        secret.assertStatus(400);
    });
});
