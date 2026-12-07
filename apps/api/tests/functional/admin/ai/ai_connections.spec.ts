import { test } from "@japa/runner";

import { AI_BUDGET_DEFAULTS } from "#services/ai/policy_defaults";
import { impersonationAbilities } from "#services/auth/impersonation";
import { createMember, staffBearer } from "#tests/helpers/members";
import {
    admin,
    approve,
    grantRow,
    pkce,
    reauthFor,
    resetOAuth,
    securityEvents,
    seedClient,
    startAuthorization,
} from "#tests/helpers/oauth";
import { auditCount } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const CONNECTIONS = "/api/v1/admin/ai/connections";
const TOKENS = "/api/v1/admin/ai/personal-tokens";
const POLICY = "/api/v1/admin/ai/policy";

/** Connects a verified app for `bearer` and answers the grant id. */
async function connectApp(client: Parameters<typeof approve>[0], bearer: string, name = "Shop Helper"): Promise<number> {
    const app = await seedClient({ verified: true, name });
    (
        await approve(client, bearer, {
            request_id: await startAuthorization(client, app, { challenge: pkce().challenge }),
            access: "read",
        })
    ).assertStatus(200);
    const row = await admin().from("oauth_grants").orderBy("id", "desc").firstOrFail();
    return Number(row.id);
}

test.group("admin / ai connections", (group) => {
    group.each.setup(() => resetOAuth());

    test("401 without a token, 403 under impersonation", async ({ client }) => {
        (await client.get(CONNECTIONS)).assertStatus(401);
        const owner = await createMember({ email: "owner@ai.test", role: "owner" });
        (
            await client.get(CONNECTIONS).bearerToken(await staffBearer(owner, impersonationAbilities(1, TEST_TENANT_ID)))
        ).assertStatus(403);
    });

    test("lists the member's own live connections; scope=all needs ai.manage", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@ai.test", role: "owner" });
        const staff = await createMember({ email: "staff@ai.test", role: "staff", displayName: "Sara" });
        const ownerBearer = await staffBearer(owner);
        const staffBearerToken = await staffBearer(staff);
        await connectApp(client, ownerBearer, "Owner App");
        const staffGrant = await connectApp(client, staffBearerToken, "Staff App");

        const mine = await client.get(CONNECTIONS).bearerToken(staffBearerToken);
        mine.assertStatus(200);
        mine.assertAgainstApiSpec();
        assert.lengthOf(mine.body().data, 1);
        const row = mine.body().data[0];
        assert.equal(row.id, staffGrant);
        assert.equal(row.client.name, "Staff App");
        assert.isTrue(row.client.verified);
        assert.equal(row.member.name, "Sara");
        assert.equal(row.kind, "oauth");

        const forbidden = await client.get(`${CONNECTIONS}?scope=all`).bearerToken(staffBearerToken);
        forbidden.assertStatus(403);
        assert.equal(forbidden.body().errors[0].code, "E_ROLE_REQUIRED");

        const all = await client.get(`${CONNECTIONS}?scope=all`).bearerToken(ownerBearer);
        all.assertStatus(200);
        assert.equal(all.body().meta.total, 2);

        const forged = await client.get(`${CONNECTIONS}?filter[]=user_id:eq:${owner.id}`).bearerToken(staffBearerToken);
        assert.lengthOf(forged.body().data, 0, "a filter only narrows the caller's own rows");
    });

    test("revoke: own, any with ai.manage, never an owner's by an admin; same-state is a no-op", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@ai.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@ai.test", role: "admin" });
        const staff = await createMember({ email: "staff@ai.test", role: "staff" });
        const adminBearer = await staffBearer(adminMember);
        const staffToken = await staffBearer(staff);
        const ownerGrant = await connectApp(client, await staffBearer(owner));
        const staffGrant = await connectApp(client, staffToken);
        const adminGrant = await connectApp(client, adminBearer);

        const refused = await client.delete(`${CONNECTIONS}/${ownerGrant}`).bearerToken(adminBearer);
        refused.assertStatus(403);
        assert.equal(refused.body().errors[0].meta?.required ?? refused.body().errors[0].required, "owner");
        (await client.delete(`${CONNECTIONS}/${adminGrant}`).bearerToken(staffToken)).assertStatus(404);

        const own = await client.delete(`${CONNECTIONS}/${staffGrant}`).bearerToken(staffToken);
        own.assertStatus(200);
        own.assertAgainstApiSpec();
        assert.equal(own.body().data.revoke_reason, "user_revoked");
        const again = await client.delete(`${CONNECTIONS}/${staffGrant}`).bearerToken(staffToken);
        again.assertStatus(200);
        assert.equal(again.body().data.revoke_reason, "user_revoked");

        const other = await client.delete(`${CONNECTIONS}/${adminGrant}`).bearerToken(await staffBearer(owner));
        assert.equal(other.body().data.revoke_reason, "admin_revoked");
        (await client.delete(`${CONNECTIONS}/999999`).bearerToken(adminBearer)).assertStatus(404);
        assert.isNull((await grantRow(ownerGrant)).revoked_at);
    });

    test("disconnect all: owners only, with the ai.disconnect_all proof", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@ai.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@ai.test", role: "admin" });
        const ownerBearer = await staffBearer(owner);
        await connectApp(client, ownerBearer);
        await connectApp(client, await staffBearer(adminMember));

        (
            await client
                .delete(CONNECTIONS)
                .bearerToken(await staffBearer(adminMember))
                .json({})
        ).assertStatus(403);
        const noProof = await client.delete(CONNECTIONS).bearerToken(ownerBearer).json({});
        noProof.assertStatus(403);
        assert.equal(noProof.body().errors[0].code, "E_REAUTH_REQUIRED");

        const res = await client
            .delete(CONNECTIONS)
            .bearerToken(ownerBearer)
            .json({ reauth_token: await reauthFor(client, ownerBearer, "ai.disconnect_all") });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.revoked, 2);
        const reasons = (await admin().from("oauth_grants")).map((row) => row.revoke_reason);
        assert.deepEqual(reasons, ["owner_revoked_all", "owner_revoked_all"]);
        assert.equal(await auditCount(TEST_TENANT_ID, "ai.connections_revoked_all"), 1);
    });
});

test.group("admin / ai personal tokens", (group) => {
    group.each.setup(() => resetOAuth());

    test("401 without a token", async ({ client }) => {
        (await client.post(TOKENS).json({ name: "x", access: "read" })).assertStatus(401);
    });

    test("creates a token shown once, with the ai.token proof", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@ai.test", role: "owner" });
        const bearer = await staffBearer(owner);
        const noProof = await client.post(TOKENS).bearerToken(bearer).json({ name: "Laptop", access: "read" });
        noProof.assertStatus(403);
        assert.equal(noProof.body().errors[0].code, "E_REAUTH_REQUIRED");

        const res = await client
            .post(TOKENS)
            .bearerToken(bearer)
            .json({
                name: "Laptop",
                access: "read_write",
                expires_in_days: 30,
                reauth_token: await reauthFor(client, bearer, "ai.token"),
            });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const { connection, token } = res.body().data;
        assert.match(token, /^raayti_mpt_/);
        assert.equal(connection.kind, "personal");
        assert.equal(connection.last_four, token.slice(-4));
        assert.isString(connection.expires_at);
        const stored = await admin().from("mcp_personal_tokens").firstOrFail();
        assert.notEqual(stored.token_hash, token, "only the hash is stored");
        assert.lengthOf(await securityEvents("personal_token_created"), 1);
        assert.equal(await auditCount(TEST_TENANT_ID, "ai.personal_token_created"), 1);
    });

    test("staff get read only, and at most ten live tokens", async ({ client, assert }) => {
        await createMember({ email: "owner@ai.test", role: "owner" });
        const staff = await createMember({ email: "staff@ai.test", role: "staff" });
        const bearer = await staffBearer(staff);
        const rw = await client
            .post(TOKENS)
            .bearerToken(bearer)
            .json({ name: "x", access: "read_write", reauth_token: await reauthFor(client, bearer, "ai.token") });
        assert.equal(rw.body().errors[0].code, "E_AI_STAFF_ACCESS");
        (
            await client
                .post(TOKENS)
                .bearerToken(bearer)
                .json({ name: "t0", access: "read", reauth_token: await reauthFor(client, bearer, "ai.token") })
        ).assertStatus(201);
        for (let i = 1; i < 10; i += 1) {
            const [grant] = await admin()
                .table("oauth_grants")
                .insert({
                    tenant_id: TEST_TENANT_ID,
                    account_id: Number(staff.accountId),
                    user_id: Number(staff.id),
                    kind: "personal",
                    access: "read",
                    name: `t${i}`,
                })
                .returning("id");
            await admin()
                .table("mcp_personal_tokens")
                .insert({
                    tenant_id: TEST_TENANT_ID,
                    grant_id: Number((grant as { id: number }).id),
                    token_hash: `${"0".repeat(63)}${i}`,
                    last_four: "abcd",
                });
        }
        const proof = await reauthFor(client, bearer, "ai.token");
        const over = await client.post(TOKENS).bearerToken(bearer).json({ name: "t11", access: "read", reauth_token: proof });
        assert.equal(over.body().errors[0].code, "E_AI_TOKEN_LIMIT");
        assert.lengthOf(await securityEvents("personal_token_created"), 1, "a refused create logs no token (t0 is the one)");

        const oldest = await admin().from("oauth_grants").where("kind", "personal").orderBy("id", "asc").firstOrFail();
        await admin()
            .from("oauth_grants")
            .where("id", oldest.id)
            .update({ revoked_at: new Date(), revoke_reason: "user_revoked" });
        const retried = await client.post(TOKENS).bearerToken(bearer).json({ name: "t11", access: "read", reauth_token: proof });
        retried.assertStatus(201);
        assert.lengthOf(await securityEvents("personal_token_created"), 2, "the limit refusal did not spend the reauth proof");
    });
});

test.group("admin / ai policy", (group) => {
    group.each.setup(() => resetOAuth());

    test("every member reads the defaults when the shop never saved a policy", async ({ client, assert }) => {
        (await client.get(POLICY)).assertStatus(401);
        await createMember({ email: "owner@ai.test", role: "owner" });
        const staff = await createMember({ email: "staff@ai.test", role: "staff" });
        const res = await client.get(POLICY).bearerToken(await staffBearer(staff));
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.staff_mode, "read");
        assert.isTrue(data.enabled);
        assert.isNull(data.updated_at);
        assert.deepEqual(data.budgets.staff, AI_BUDGET_DEFAULTS.staff);
    });

    test("owners change it; a same-value PATCH writes nothing", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@ai.test", role: "owner", displayName: "Nima" });
        const adminMember = await createMember({ email: "admin@ai.test", role: "admin" });
        const bearer = await staffBearer(owner);
        (
            await client
                .patch(POLICY)
                .bearerToken(await staffBearer(adminMember))
                .json({ enabled: false })
        ).assertStatus(403);

        const res = await client
            .patch(POLICY)
            .bearerToken(bearer)
            .json({
                staff_mode: "read_write",
                media_import_hosts: ["cdn.example.com"],
                budgets: { staff: { writes_per_day: 50 } },
            });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.staff_mode, "read_write");
        assert.equal(res.body().data.budgets.staff.writes_per_day, 50);
        assert.equal(res.body().data.updated_by.name, "Nima");
        assert.equal(await auditCount(TEST_TENANT_ID, "ai.policy_changed"), 1);
        const audit = await admin().from("admin_audit_log").where("action", "ai.policy_changed").firstOrFail();
        assert.equal(audit.payload.from.staff_mode, "read");
        assert.equal(audit.payload.to.staff_mode, "read_write");

        const same = await client
            .patch(POLICY)
            .bearerToken(bearer)
            .json({ staff_mode: "read_write", budgets: { staff: { writes_per_day: 50 } } });
        same.assertStatus(200);
        assert.equal(await auditCount(TEST_TENANT_ID, "ai.policy_changed"), 1, "no audit row for a same-value PATCH");
    });

    test("refuses IP literals, limits above the ceiling and staff above admin", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@ai.test", role: "owner" });
        const bearer = await staffBearer(owner);
        for (const body of [
            { media_import_hosts: ["10.0.0.1"] },
            { media_import_hosts: ["*.example.com"] },
            { budgets: { owner: { bulk_items_max: 6000 } } },
            { budgets: { staff: { writes_per_day: AI_BUDGET_DEFAULTS.admin.writes_per_day + 1 } } },
        ]) {
            const res = await client.patch(POLICY).bearerToken(bearer).json(body);
            res.assertStatus(422);
        }
        assert.equal(await auditCount(TEST_TENANT_ID, "ai.policy_changed"), 0);
        assert.isNull(await admin().from("ai_policies").where("tenant_id", TEST_TENANT_ID).first());
    });

    test("turning AI off refuses new consents", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@ai.test", role: "owner" });
        const bearer = await staffBearer(owner);
        (await client.patch(POLICY).bearerToken(bearer).json({ enabled: false })).assertStatus(200);
        const app = await seedClient({ verified: true });
        const res = await approve(client, bearer, {
            request_id: await startAuthorization(client, app, { challenge: pkce().challenge }),
            access: "read",
        });
        assert.equal(res.body().errors[0].code, "E_AI_DISABLED");
    });
});
