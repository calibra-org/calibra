import { test } from "@japa/runner";

import AiSweepJob from "#jobs/ai_sweep_job";
import McpLogPruneJob from "#jobs/mcp_log_prune_job";
import { flushMcpWrites } from "#services/ai/request_log";
import { runAiSweep, runMcpLogPrune } from "#services/oauth/sweep";
import { createMember } from "#tests/helpers/members";
import { admin, grantRow, LOOPBACK, resetOAuth, seedClient } from "#tests/helpers/oauth";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const DAY = 24 * 60 * 60 * 1000;

async function grant(member: { id: unknown; accountId: unknown }, fields: Record<string, unknown> = {}): Promise<number> {
    const [row] = await admin()
        .table("oauth_grants")
        .insert({
            tenant_id: TEST_TENANT_ID,
            account_id: Number(member.accountId),
            user_id: Number(member.id),
            kind: "oauth",
            access: "read",
            name: "spec",
            ...fields,
        })
        .returning("id");
    return Number((row as { id: number }).id);
}

/** The hourly `ai-sweep` and the daily `mcp-log-prune` (`docs/mcp.md` §3.6). */
test.group("oauth / sweep jobs", (group) => {
    group.each.setup(() => resetOAuth());

    test("expires idle grants and expired personal tokens, revokes blocked clients' grants", async ({ assert }) => {
        const owner = await createMember({ email: "owner@sweep.test", role: "owner" });
        const blocked = await seedClient({ blocked: true });
        const live = await seedClient();
        const idle = await grant(owner, { last_used_at: new Date(Date.now() - 91 * DAY) });
        const fresh = await grant(owner, { client_id: live.id });
        const ofBlocked = await grant(owner, { client_id: blocked.id });
        const pat = await grant(owner, { kind: "personal" });
        await admin()
            .table("mcp_personal_tokens")
            .insert({
                tenant_id: TEST_TENANT_ID,
                grant_id: pat,
                token_hash: "f".repeat(64),
                last_four: "abcd",
                expires_at: new Date(Date.now() - 1000),
            });

        const result = await runAiSweep();
        assert.equal(result.idleExpired, 1);
        assert.equal(result.tokensExpired, 1);
        assert.equal(result.clientBlocked, 1);
        assert.equal((await grantRow(idle)).revoke_reason, "idle_expired");
        assert.equal((await grantRow(pat)).revoke_reason, "token_expired");
        assert.equal((await grantRow(ofBlocked)).revoke_reason, "client_blocked");
        assert.isNull((await grantRow(fresh)).revoked_at);
        assert.equal((await runAiSweep()).idleExpired, 0, "idempotent");
    });

    test("deletes old requests, codes, tokens, unused DCR clients and idempotency keys", async ({ assert }) => {
        const owner = await createMember({ email: "owner@sweep.test", role: "owner" });
        const old = new Date(Date.now() - 2 * DAY);
        const stale = await seedClient({ createdAt: old });
        const used = await seedClient({ createdAt: old });
        const recent = await seedClient();
        const usedGrant = await grant(owner, { client_id: used.id });
        await admin()
            .table("oauth_authorization_requests")
            .insert({
                public_id: `mar_${"o".repeat(32)}`,
                client_id: recent.id,
                redirect_uri: LOOPBACK,
                code_challenge: "c".repeat(43),
                requested_access: "read",
                resource: "https://mcp.raayti.test/mcp",
                created_at: old,
                expires_at: old,
            });
        await admin()
            .table("oauth_authorization_codes")
            .insert({
                tenant_id: TEST_TENANT_ID,
                grant_id: usedGrant,
                code_hash: "a".repeat(64),
                redirect_uri: LOOPBACK,
                code_challenge: "c".repeat(43),
                client_id: used.id,
                resource: "https://mcp.raayti.test/mcp",
                expires_at: old,
            });
        const [refresh] = await admin()
            .table("oauth_refresh_tokens")
            .insert({
                tenant_id: TEST_TENANT_ID,
                grant_id: usedGrant,
                token_hash: "b".repeat(64),
                rotated_at: new Date(Date.now() - 31 * DAY),
            })
            .returning("id");
        await admin()
            .table("oauth_access_tokens")
            .insert({
                tenant_id: TEST_TENANT_ID,
                grant_id: usedGrant,
                refresh_token_id: Number((refresh as { id: number }).id),
                token_hash: "d".repeat(64),
                expires_at: new Date(Date.now() - 8 * DAY),
            });
        await admin()
            .table("admin_idempotency_keys")
            .insert({ tenant_id: TEST_TENANT_ID, key: "k1", route_name: "r", request_sha256: "e".repeat(64), created_at: old });

        const result = await runAiSweep();
        assert.equal(result.requestsDeleted, 1);
        assert.equal(result.codesDeleted, 1);
        assert.equal(result.accessTokensDeleted, 1);
        assert.equal(result.refreshTokensDeleted, 1);
        assert.equal(result.dcrClientsDeleted, 1);
        assert.equal(result.idempotencyKeysDeleted, 1);
        const clients = (await admin().from("oauth_clients").select("id")).map((row) => Number(row.id)).sort();
        assert.deepEqual(clients, [used.id, recent.id].sort(), `${stale.id} was removed`);
    });

    test("prunes the request log, budget rows and security events past retention", async ({ assert }) => {
        await admin()
            .table("oauth_security_events")
            .insert([
                { event: "consent_denied", occurred_at: new Date(Date.now() - 181 * DAY), detail: "{}" },
                { event: "consent_denied", occurred_at: new Date(), detail: "{}" },
            ]);
        const owner = await createMember({ email: "owner@sweep.test", role: "owner" });
        const day = (ms: number) => new Date(Date.now() - ms).toISOString().slice(0, 10);
        await admin()
            .table("ai_budget_usage")
            .insert([
                { tenant_id: TEST_TENANT_ID, user_id: Number(owner.id), day: day(36 * DAY), metric: "writes_per_day", amount: 3 },
                { tenant_id: TEST_TENANT_ID, user_id: Number(owner.id), day: day(0), metric: "writes_per_day", amount: 1 },
            ]);
        const result = await runMcpLogPrune();
        assert.equal(result.securityEvents, 1);
        assert.equal(result.budgetUsage, 1);
        assert.equal(Number((await admin().from("oauth_security_events").count("* as n").first())!.n), 1);
    });

    test("the scheduled jobs run the bodies", async ({ assert }) => {
        const owner = await createMember({ email: "owner@sweep.test", role: "owner" });
        const idle = await grant(owner, { last_used_at: new Date(Date.now() - 91 * DAY) });
        await admin()
            .table("oauth_security_events")
            .insert({ event: "consent_denied", occurred_at: new Date(Date.now() - 181 * DAY), detail: "{}" });
        await new AiSweepJob().execute();
        await new McpLogPruneJob().execute();
        assert.equal((await grantRow(idle)).revoke_reason, "idle_expired");
        await flushMcpWrites();
        /** The old row is pruned; the only event left is the listener's record of this revocation. */
        const events = await admin().from("oauth_security_events").select("event", "reason", "grant_id");
        assert.deepEqual(
            events.map((row) => ({ ...row, grant_id: Number(row.grant_id) })),
            [{ event: "grant_revoked", reason: "idle_expired", grant_id: idle }],
        );
    });
});
