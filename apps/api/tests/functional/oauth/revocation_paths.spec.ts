import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { AccountService } from "#services/accounts/account_service";
import type { GrantRevokeReason } from "#services/ai/grant_types";
import { runAiSweep } from "#services/oauth/sweep";
import { switchToAppRoleConnection } from "#tests/helpers/app_role";
import { createMember, staffBearer } from "#tests/helpers/members";
import { admin, connect, grantRow, LOOPBACK, resetOAuth, securityEvents, token } from "#tests/helpers/oauth";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

type Connected = Awaited<ReturnType<typeof connect>>;

interface RevocationPath {
    reason: GrantRevokeReason;
    /** Revokes the connection through a path that runs with no tenant context. */
    revoke: (client: ApiClient, connected: Connected, accountId: number) => Promise<void>;
    /** Whether the member is belled (not when they revoked it themselves). */
    bell: boolean;
}

/** Every tenant-less way a connection ends (`docs/mcp.md` §3.4, §3.5). */
const PATHS: RevocationPath[] = [
    {
        reason: "password_changed",
        bell: true,
        revoke: async (_client, _connected, accountId) => AccountService.setPassword(accountId, "N3wPassw0rd!x"),
    },
    {
        reason: "account_deactivated",
        bell: true,
        revoke: async (_client, _connected, accountId) => AccountService.deactivate(accountId),
    },
    {
        reason: "code_reuse",
        bell: true,
        revoke: async (client, { app, code, verifier }) => {
            const res = await token(client, {
                grant_type: "authorization_code",
                code,
                redirect_uri: LOOPBACK,
                client_id: app.clientId,
                code_verifier: verifier,
            });
            res.assertStatus(400);
        },
    },
    {
        reason: "refresh_reuse",
        bell: true,
        revoke: async (client, { app, tokens }) => {
            const form = { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: app.clientId };
            (await token(client, form)).assertStatus(200);
            await admin()
                .from("oauth_refresh_tokens")
                .whereNotNull("rotated_at")
                .update({ rotated_at: new Date(Date.now() - 60_000) });
            (await token(client, form)).assertStatus(400);
        },
    },
    {
        reason: "client_revoked",
        bell: true,
        revoke: async (client, { app, tokens }) => {
            (
                await client.post("/api/v1/oauth/revoke").form({ token: tokens.refresh_token, client_id: app.clientId })
            ).assertStatus(200);
        },
    },
    {
        reason: "idle_expired",
        bell: true,
        revoke: async (_client, { grantId }) => {
            await admin()
                .from("oauth_grants")
                .where("id", grantId)
                .update({ last_used_at: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000) });
            await runAiSweep();
        },
    },
];

test.group("oauth / tenant-less revocation paths", (group) => {
    group.each.setup(() => resetOAuth());

    test("{reason}: the grant is revoked with an audit row, a security event and the member's bell")
        .with(PATHS)
        .run(async ({ client, assert }, path) => {
            const owner = await createMember({ email: "owner@revoke.test", role: "owner" });
            const connected = await connect(client, await staffBearer(owner));
            await path.revoke(client, connected, Number(owner.accountId));

            const grant = await grantRow(connected.grantId);
            assert.isNotNull(grant.revoked_at);
            assert.equal(grant.revoke_reason, path.reason);
            const audit = await admin()
                .from("admin_audit_log")
                .where("tenant_id", TEST_TENANT_ID)
                .where("action", "ai.connection_revoked")
                .where("entity_id", connected.grantId)
                .first();
            assert.isNotNull(audit, "audit row in the grant's shop");
            const bell = await admin()
                .from("admin_notifications")
                .where("tenant_id", TEST_TENANT_ID)
                .where("user_id", Number(owner.id))
                .where("type", "ai.connection_revoked")
                .first();
            assert.equal(bell !== null && bell !== undefined, path.bell, "bell for the member");
            const events = await securityEvents("grant_revoked");
            assert.isTrue(
                events.some((event) => Number(event.grant_id) === connected.grantId && event.reason === path.reason),
                "grant_revoked security event",
            );
        });
});

test.group("oauth / runtime role", (group) => {
    group.each.setup(() => resetOAuth());

    test("connect, refresh and revoke work with the default connection as raayti_app", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@approle.test", role: "owner" });
        const bearer = await staffBearer(owner);
        const restore = await switchToAppRoleConnection();
        try {
            const { app, tokens, grantId } = await connect(client, bearer);
            const rotated = await token(client, {
                grant_type: "refresh_token",
                refresh_token: tokens.refresh_token,
                client_id: app.clientId,
            });
            rotated.assertStatus(200);
            const listed = await client.get("/api/v1/admin/ai/connections").bearerToken(bearer);
            listed.assertStatus(200);
            assert.lengthOf(listed.body().data, 1);
            (await client.delete(`/api/v1/admin/ai/connections/${grantId}`).bearerToken(bearer)).assertStatus(200);
            assert.equal((await grantRow(grantId)).revoke_reason, "user_revoked");
        } finally {
            await restore();
        }
    });
});
