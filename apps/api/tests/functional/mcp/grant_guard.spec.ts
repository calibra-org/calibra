import { test } from "@japa/runner";

import env from "#start/env";
import { assertionFor, createGrant, grantRequest, requestLog, resetMcp, securityEvents } from "#tests/helpers/mcp";
import { createMember, staffBearer } from "#tests/helpers/members";
import { admin } from "#tests/helpers/team";

const CONTEXT = "/api/v1/admin/mcp/context";

/**
 * The staff guard's `mga_` branch (`docs/mcp.md` §4.9.2): only a fresh assertion for this shop and
 * this MCP request, from the internal network with the service secret, for a live token and grant,
 * acts as the member. Every refusal before the grant resolves is a 401 with a security event; the
 * dashboard's `act_` path is unchanged.
 */
test.group("mcp / grant guard", (group) => {
    group.each.setup(async () => {
        await resetMcp();
    });

    test("a valid assertion acts as the member and bumps the grant's idle clock", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@guard.test", role: "owner" });
        const grant = await createGrant(owner);
        await admin()
            .from("oauth_grants")
            .where("id", grant.id)
            .update({ last_used_at: new Date(Date.now() - 3_600_000) });
        const res = await grantRequest(client, "get", CONTEXT, grant, { tool: "shop_overview" });
        res.assertStatus(200);
        assert.equal(res.body().data.member.id, Number(owner.id));
        assert.equal(res.body().data.connection.access, "read_write");
        await requestLog(grant.id);
        const row = await admin().from("oauth_grants").where("id", grant.id).first();
        assert.isAbove(new Date(row.last_used_at).getTime(), Date.now() - 60_000);
    });

    test("an expired assertion, a bad MAC, another shop or another request id is a 401", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@guard.test", role: "owner" });
        const grant = await createGrant(owner);
        const now = Math.floor(Date.now() / 1000);
        const cases = [
            { override: { iat: now - 120, exp: now - 60 }, reason: "expired" },
            { assertion: assertionFor(grant, "r", {}, "x".repeat(48)), reason: "bad_mac" },
            { override: { tid: grant.tenantId + 1 }, reason: "tenant" },
            { override: { rid: "00000000-0000-4000-8000-000000000000" }, reason: "request_id" },
            { override: { iat: now, exp: now + 3600 }, reason: "lifetime" },
        ];
        for (const call of cases) {
            const res = await grantRequest(client, "get", CONTEXT, grant, call);
            assert.equal(res.status(), 401, call.reason);
        }
        const reasons = (await securityEvents("assertion_rejected")).map((row) => row.reason);
        assert.sameMembers(reasons, ["expired", "bad_mac", "tenant", "request_id", "lifetime"]);
    });

    test("a wrong service secret or a peer outside MCP_INTERNAL_CIDR is a 401", async ({ client, assert, cleanup }) => {
        const owner = await createMember({ email: "owner@guard.test", role: "owner" });
        const grant = await createGrant(owner);
        (await grantRequest(client, "get", CONTEXT, grant, { service: "wrong-secret" })).assertStatus(401);

        const cidr = env.get("MCP_INTERNAL_CIDR");
        env.set("MCP_INTERNAL_CIDR", "10.99.0.0/16");
        cleanup(() => env.set("MCP_INTERNAL_CIDR", cidr ?? ""));
        (await grantRequest(client, "get", CONTEXT, grant)).assertStatus(401);
        const reasons = (await securityEvents("assertion_rejected")).map((row) => row.reason);
        assert.sameMembers(reasons, ["secret", "peer"]);
    });

    test("a revoked token or grant, an expired token and an idle grant answer E_MCP_GRANT_REVOKED", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ email: "owner@guard.test", role: "owner" });

        const revokedToken = await createGrant(owner);
        await admin().from("oauth_access_tokens").where("id", revokedToken.tokenId).update({ revoked_at: new Date() });
        const revokedGrant = await createGrant(owner);
        await admin()
            .from("oauth_grants")
            .where("id", revokedGrant.id)
            .update({ revoked_at: new Date(), revoke_reason: "user_revoked" });
        const expired = await createGrant(owner, { expiresAt: new Date(Date.now() - 1000) });
        const idle = await createGrant(owner, { tokenKind: "personal" });
        await admin()
            .from("oauth_grants")
            .where("id", idle.id)
            .update({ last_used_at: new Date(Date.now() - 91 * 86_400_000) });

        for (const grant of [revokedToken, revokedGrant, expired, idle]) {
            const res = await grantRequest(client, "get", CONTEXT, grant);
            res.assertStatus(401);
            assert.equal(res.body().errors[0].code, "E_MCP_GRANT_REVOKED");
        }
    });

    test("an assertion naming another member's token is refused", async ({ client }) => {
        const owner = await createMember({ email: "owner@guard.test", role: "owner" });
        const staff = await createMember({ email: "staff@guard.test", role: "staff" });
        const mine = await createGrant(owner);
        const theirs = await createGrant(staff);
        (await grantRequest(client, "get", CONTEXT, mine, { override: { tok: theirs.tokenId } })).assertStatus(401);
    });

    test("a removed member's grant reaches nothing, even with a forged live grant row", async ({ client }) => {
        const owner = await createMember({ email: "owner@guard.test", role: "owner" });
        const staff = await createMember({ email: "staff@guard.test", role: "staff" });
        const grant = await createGrant(staff);
        await admin().from("users").where("id", String(staff.id)).update({ deleted_at: new Date() });
        (await grantRequest(client, "get", CONTEXT, grant)).assertStatus(404);
        (await client.get("/api/v1/admin/membership").bearerToken(await staffBearer(owner))).assertStatus(200);
    });

    test("the owner's kill switch and staff mode off refuse grant requests", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@guard.test", role: "owner" });
        const staff = await createMember({ email: "staff@guard.test", role: "staff" });
        const ownerGrant = await createGrant(owner);
        const staffGrant = await createGrant(staff);

        await admin().table("ai_policies").insert({ tenant_id: ownerGrant.tenantId, staff_mode: "off" });
        const staffRes = await grantRequest(client, "get", CONTEXT, staffGrant);
        staffRes.assertStatus(403);
        assert.equal(staffRes.body().errors[0].code, "E_AI_STAFF_ACCESS");
        (await grantRequest(client, "get", CONTEXT, ownerGrant)).assertStatus(200);

        await admin().from("ai_policies").where("tenant_id", ownerGrant.tenantId).update({ enabled: false });
        const off = await grantRequest(client, "get", CONTEXT, ownerGrant);
        off.assertStatus(403);
        assert.equal(off.body().errors[0].code, "E_AI_DISABLED");
    });

    test("a staff member's read-write grant is read-only with no policy row", async ({ client, assert }) => {
        const staff = await createMember({ email: "staff@guard.test", role: "staff" });
        const grant = await createGrant(staff, { access: "read_write" });
        const res = await grantRequest(client, "get", CONTEXT, grant);
        res.assertStatus(200);
        assert.equal(res.body().data.connection.access, "read");
        assert.equal(res.body().data.policy.staff_mode, "read");
    });

    test("dashboard sessions are unchanged: an act_ token still works and never gets ctx.mcp", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@guard.test", role: "owner" });
        const bearer = await staffBearer(owner);
        const membership = await client.get("/api/v1/admin/membership").bearerToken(bearer);
        membership.assertStatus(200);
        assert.equal(membership.body().data.membership.role, "owner");
        const orders = await client.get("/api/v1/admin/orders/counts").bearerToken(bearer);
        orders.assertStatus(200);
        (await client.get(CONTEXT).bearerToken(bearer)).assertStatus(404);
    });
});
