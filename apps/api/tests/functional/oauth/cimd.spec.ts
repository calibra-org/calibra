import { test } from "@japa/runner";

import { setSafeFetchResolver, setSafeFetchTransport } from "#services/net/safe_fetch";
import { KNOWN_CLIENTS } from "#services/oauth/known_clients";
import { ADMIN_ORIGIN, admin, authorizeRaw, fakeCimd, LOOPBACK, pkce, resetOAuth, securityEvents } from "#tests/helpers/oauth";

const DOC_URL = "https://tools.example/oauth/client.json";

function doc(overrides: Record<string, unknown> = {}) {
    return {
        client_id: DOC_URL,
        client_name: "Shop Helper",
        redirect_uris: [LOOPBACK],
        token_endpoint_auth_method: "none",
        ...overrides,
    };
}

function authorize(client: Parameters<typeof authorizeRaw>[0], clientId: string, redirectUri = LOOPBACK) {
    return authorizeRaw(client, {
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: pkce().challenge,
        code_challenge_method: "S256",
    });
}

const CONSENT_ERROR = `${ADMIN_ORIGIN}/oauth/consent?error=invalid_client`;

/** CIMD clients (`docs/mcp.md` §4.1.6): fetched through `safe_fetch`, validated, cached, never followed. */
test.group("oauth / client id metadata documents", (group) => {
    group.each.setup(() => resetOAuth());
    group.each.teardown(() => {
        setSafeFetchResolver(null);
        setSafeFetchTransport(null);
    });

    test("fetches, stores and caches a valid document", async ({ client, assert }) => {
        const { hits } = fakeCimd({ [DOC_URL]: { body: doc(), headers: { "cache-control": "max-age=600" } } });
        const first = await authorize(client, DOC_URL);
        assert.match(String(first.header("location")), /request=mar_/);
        const row = await admin().from("oauth_clients").where("client_id", DOC_URL).firstOrFail();
        assert.equal(row.kind, "cimd");
        assert.equal(row.client_name, "Shop Helper");
        assert.isFalse(row.verified);
        await authorize(client, DOC_URL);
        assert.lengthOf(hits, 1, "the second authorization used the cached row");
        assert.equal(hits[0]!.address, "93.184.216.34");
        assert.equal(hits[0]!.headers.Accept, "application/json");
    });

    test("a document on the verified list is verified", async ({ client, assert }) => {
        const [url, uris] = Object.entries(KNOWN_CLIENTS)[0]!;
        fakeCimd({ [url]: { body: { client_id: url, client_name: "Claude Code", redirect_uris: [...uris] } } });
        const res = await authorize(client, url, "http://localhost:50000/callback");
        assert.match(String(res.header("location")), /request=mar_/, "a verified app may use its own name");
        assert.isTrue((await admin().from("oauth_clients").where("client_id", url).firstOrFail()).verified);
    });

    test("a redirect is refused, recorded, and not retried for five minutes", async ({ client, assert }) => {
        const { hits } = fakeCimd({
            [DOC_URL]: { status: 302, headers: { location: "http://169.254.169.254/latest" }, body: "" },
        });
        assert.equal((await authorize(client, DOC_URL)).header("location"), CONSENT_ERROR);
        assert.equal((await authorize(client, DOC_URL)).header("location"), CONSENT_ERROR);
        assert.lengthOf(hits, 1, "the failure is cached");
        const events = await securityEvents("client_fetch_failed");
        assert.lengthOf(events, 1);
        assert.equal(events[0]!.reason, "redirect");
        assert.equal(Number((await admin().from("oauth_clients").count("* as n").first())!.n), 0);
    });

    test("a known client whose document is blocked connects from its reviewed copy", async ({ client, assert }) => {
        const [url] = Object.entries(KNOWN_CLIENTS)[0]!;
        const { hits } = fakeCimd({ [url]: { status: 302, headers: { location: "https://claude.ai/unsupported" }, body: "" } });
        const res = await authorize(client, url, "http://localhost:62137/callback");
        assert.match(String(res.header("location")), /request=mar_/, "the reviewed copy stands in for the blocked fetch");
        const row = await admin().from("oauth_clients").where("client_id", url).firstOrFail();
        assert.equal(row.client_name, "Claude Code");
        assert.isTrue(row.verified);
        const ttl = (new Date(row.metadata_expires_at).getTime() - Date.now()) / 1000;
        assert.isAbove(ttl, 30 * 60, "the copy is cached for about an hour");
        assert.isAtMost(ttl, 60 * 60 + 5);
        const events = await securityEvents("client_fetch_failed");
        assert.lengthOf(events, 1);
        assert.equal(events[0]!.reason, "redirect");
        await authorize(client, url, "http://localhost:62137/callback");
        assert.lengthOf(hits, 1, "the stored copy serves the next authorization");
    });

    test("an unknown client gets no stand-in when its fetch is blocked", async ({ client, assert }) => {
        fakeCimd({ [DOC_URL]: { status: 302, headers: { location: "https://tools.example/elsewhere" }, body: "" } });
        assert.equal((await authorize(client, DOC_URL)).header("location"), CONSENT_ERROR);
    });

    test("the wrong content type is refused", async ({ client, assert }) => {
        fakeCimd({ [DOC_URL]: { body: doc(), headers: { "content-type": "text/html" } } });
        assert.equal((await authorize(client, DOC_URL)).header("location"), CONSENT_ERROR);
        assert.equal((await securityEvents("client_fetch_failed"))[0]!.reason, "content_type");
    });

    test("a port other than 443, plain http and userinfo are never fetched", async ({ client, assert }) => {
        const { hits } = fakeCimd({});
        for (const url of [
            "https://tools.example:8443/client.json",
            "http://tools.example/client.json",
            "https://u:p@tools.example/client.json",
            "https://tools.example/",
        ]) {
            assert.equal((await authorize(client, url)).header("location"), CONSENT_ERROR, url);
        }
        assert.lengthOf(hits, 0);
    });

    test("a host resolving to a private address is refused before any connection", async ({ client, assert }) => {
        const { hits } = fakeCimd({ [DOC_URL]: { body: doc() } });
        for (const address of ["10.0.0.7", "127.0.0.1", "169.254.169.254", "::ffff:192.168.0.1", "64:ff9b::a00:1", "fd00::1"]) {
            await resetOAuth();
            fakeCimd({ [DOC_URL]: { body: doc() } });
            setSafeFetchResolver(async () => [address]);
            assert.equal((await authorize(client, DOC_URL)).header("location"), CONSENT_ERROR, address);
            assert.equal((await securityEvents("client_fetch_failed"))[0]!.reason, "address", address);
        }
        assert.lengthOf(hits, 0);
    });

    test("a document must name itself, list valid redirects and use no client secret", async ({ client, assert }) => {
        for (const bad of [
            doc({ client_id: "https://elsewhere.example/c.json" }),
            doc({ redirect_uris: ["javascript:alert(1)"] }),
            doc({ redirect_uris: [] }),
            doc({ token_endpoint_auth_method: "client_secret_post" }),
            doc({ client_name: "" }),
        ]) {
            await resetOAuth();
            fakeCimd({ [DOC_URL]: { body: bad } });
            assert.equal((await authorize(client, DOC_URL)).header("location"), CONSENT_ERROR);
        }
    });

    test("an unverified document using a protected name is suspected impersonation", async ({ client, assert }) => {
        fakeCimd({ [DOC_URL]: { body: doc({ client_name: "Claude for Shops" }) } });
        assert.equal(
            (await authorize(client, DOC_URL)).header("location"),
            `${ADMIN_ORIGIN}/oauth/consent?error=impersonation_suspected`,
        );
    });

    test("an oversize document is refused", async ({ client, assert }) => {
        fakeCimd({ [DOC_URL]: { body: doc({ padding: "x".repeat(20_000) }) } });
        assert.equal((await authorize(client, DOC_URL)).header("location"), CONSENT_ERROR);
        assert.equal((await securityEvents("client_fetch_failed"))[0]!.reason, "too_large");
    });
});
