import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { randomUUID } from "node:crypto";

import { verifyAssertion } from "#services/ai/assertion";
import { mintMcpSecret, mintPersonalToken } from "#services/ai/tokens";
import env from "#start/env";
import { createGrant, grantRequest, resetMcp, securityEvents } from "#tests/helpers/mcp";
import { createMember, staffBearer } from "#tests/helpers/members";
import { admin } from "#tests/helpers/team";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

const INTROSPECT = "/internal/mcp/introspect";

function introspect(client: ApiClient, token: string, requestId = randomUUID()) {
    return client
        .post(INTROSPECT)
        .header("X-Raayti-Mcp-Service", env.get("MCP_SERVICE_SECRET")!)
        .json({ token, request_id: requestId });
}

/**
 * `POST /internal/mcp/introspect` (`docs/mcp.md` §4.8): a live token answers its grant, the shop's
 * policy and a 60-second assertion bound to the MCP request; every dead end answers `{ active: false }`
 * with no detail, and an idle grant or an expired personal token is revoked on the way, with its audit
 * row, bell and security event.
 */
test.group("mcp / introspection", (group) => {
    group.each.setup(async () => {
        await resetMcp();
    });

    test("an access token answers the grant, the policy and an assertion bound to that request", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@intro.test", role: "owner" });
        const grant = await createGrant(owner);
        const rid = randomUUID();
        const res = await introspect(client, grant.token, rid);
        res.assertStatus(200);
        assert.equal(res.header("cache-control"), "no-store");
        const body = res.body();
        assert.isTrue(body.active);
        assert.equal(body.token_kind, "access");
        assert.deepEqual(body.scopes, ["shop:read", "shop:write"]);
        assert.equal(body.resource, "https://mcp.raayti.test/mcp");
        assert.deepInclude(body.grant, {
            id: grant.id,
            kind: "oauth",
            access: "read_write",
            tenant_id: TEST_TENANT_ID,
            shop_slug: TEST_TENANT_SLUG,
            account_id: grant.accountId,
            user_id: grant.userId,
            role: "owner",
        });
        assert.deepEqual(body.grant.client, { id: grant.clientId, name: "Claude", redirect_host: "claude.ai", verified: true });
        assert.deepEqual(body.policy, { enabled: true, staff_mode: "read", media_import: false });
        const verified = verifyAssertion(env.get("MCP_ASSERTION_KEY")!, body.assertion);
        assert.isTrue(verified.ok);
        if (verified.ok) assert.equal(verified.payload.rid, rid);

        const call = await grantRequest(client, "get", "/api/v1/admin/mcp/context", grant, { rid, assertion: body.assertion });
        call.assertStatus(200);
        const otherRequest = await grantRequest(client, "get", "/api/v1/admin/mcp/context", grant, { assertion: body.assertion });
        otherRequest.assertStatus(401);
    });

    test("a personal token of a staff member with no policy row is read-only", async ({ client, assert }) => {
        const staff = await createMember({ email: "staff@intro.test", role: "staff" });
        const grant = await createGrant(staff, { tokenKind: "personal", access: "read_write" });
        const body = (await introspect(client, grant.token)).body();
        assert.isTrue(body.active);
        assert.equal(body.token_kind, "personal");
        assert.isNull(body.expires_at);
        assert.equal(body.grant.access, "read");
        assert.deepEqual(body.scopes, ["shop:read"]);
        assert.isNull(body.grant.client);
    });

    test("malformed, mistyped, unknown, revoked and expired tokens are inactive", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@intro.test", role: "owner" });
        const revoked = await createGrant(owner);
        await admin().from("oauth_access_tokens").where("id", revoked.tokenId).update({ revoked_at: new Date() });
        const expired = await createGrant(owner, { expiresAt: new Date(Date.now() - 1000) });
        const deadGrant = await createGrant(owner, { tokenKind: "personal" });
        await admin()
            .from("oauth_grants")
            .where("id", deadGrant.id)
            .update({ revoked_at: new Date(), revoke_reason: "user_revoked" });
        const blocked = await createGrant(owner);
        await admin().from("oauth_clients").where("id", blocked.clientId!).update({ blocked_at: new Date() });
        const personal = mintPersonalToken();
        const typo = `${personal.slice(0, -1)}${personal.endsWith("A") ? "B" : "A"}`;

        for (const token of [
            "nope",
            typo,
            mintMcpSecret("mat_"),
            personal,
            revoked.token,
            expired.token,
            deadGrant.token,
            blocked.token,
        ]) {
            const res = await introspect(client, token);
            res.assertStatus(200);
            assert.deepEqual(res.body(), { active: false }, token.slice(0, 12));
        }
    });

    test("a removed member, a deactivated account and the platform switch answer inactive", async ({
        client,
        assert,
        cleanup,
    }) => {
        const owner = await createMember({ email: "owner@intro.test", role: "owner" });
        const staff = await createMember({ email: "staff@intro.test", role: "staff" });
        const removed = await createGrant(staff);
        await admin().from("users").where("id", String(staff.id)).update({ deleted_at: new Date() });
        assert.isFalse((await introspect(client, removed.token)).body().active);

        const live = await createGrant(owner);
        assert.isTrue((await introspect(client, live.token)).body().active);
        env.set("MCP_ENABLED", false);
        cleanup(() => env.set("MCP_ENABLED", true));
        assert.deepEqual((await introspect(client, live.token)).body(), { active: false });
        env.set("MCP_ENABLED", true);

        await admin().from("accounts").where("id", String(owner.accountId)).update({ deactivated_at: new Date() });
        assert.isFalse((await introspect(client, live.token)).body().active);
    });

    test("an idle grant and an expired personal token are revoked, audited and belled", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@intro.test", role: "owner" });
        const idle = await createGrant(owner);
        await admin()
            .from("oauth_grants")
            .where("id", idle.id)
            .update({ last_used_at: new Date(Date.now() - 91 * 86_400_000) });
        const lapsed = await createGrant(owner, { tokenKind: "personal", expiresAt: new Date(Date.now() - 1000) });

        assert.isFalse((await introspect(client, idle.token)).body().active);
        assert.isFalse((await introspect(client, lapsed.token)).body().active);

        assert.equal((await admin().from("oauth_grants").where("id", idle.id).first()).revoke_reason, "idle_expired");
        assert.equal((await admin().from("oauth_grants").where("id", lapsed.id).first()).revoke_reason, "token_expired");
        const audits = await admin().from("admin_audit_log").where("action", "ai.connection_revoked").orderBy("id");
        assert.deepEqual(
            audits.map((row) => [Number(row.entity_id), row.entity_kind, row.payload.reason]),
            [
                [idle.id, "ai_grant", "idle_expired"],
                [lapsed.id, "ai_grant", "token_expired"],
            ],
        );
        const bells = await admin()
            .from("admin_notifications")
            .where("type", "ai.connection_revoked")
            .where("user_id", String(owner.id));
        assert.lengthOf(bells, 2);
        const events = await securityEvents("grant_revoked");
        assert.sameMembers(
            events.map((row) => row.reason),
            ["idle_expired", "token_expired"],
        );
    });

    test("removing a member revokes with an audit row, a bell and a security event", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@intro.test", role: "owner" });
        const staff = await createMember({ email: "staff@intro.test", role: "staff" });
        const grant = await createGrant(staff);
        (
            await client
                .delete(`/api/v1/admin/team/members/${staff.id}`)
                .bearerToken(await staffBearer(owner))
                .json({})
        ).assertStatus(204);
        const audit = await admin().from("admin_audit_log").where("action", "ai.connection_revoked").first();
        assert.equal(Number(audit.entity_id), grant.id);
        assert.equal(audit.payload.reason, "member_removed");
        assert.isNotNull(
            await admin()
                .from("admin_notifications")
                .where("type", "ai.connection_revoked")
                .where("user_id", String(staff.id))
                .first(),
        );
        const [event] = await securityEvents("grant_revoked");
        assert.equal(event.reason, "member_removed");
        assert.equal(Number(event.grant_id), grant.id);
    });

    test("a request id that is not a UUID is a 422", async ({ client }) => {
        const res = await client
            .post(INTROSPECT)
            .header("X-Raayti-Mcp-Service", env.get("MCP_SERVICE_SECRET")!)
            .json({ token: "mat_x", request_id: "r" });
        res.assertStatus(422);
    });
});
