import { test } from "@japa/runner";

import { impersonationAbilities } from "#services/auth/impersonation";
import { createGrant, grantRequest, resetMcp, type TestGrant } from "#tests/helpers/mcp";
import { createMember, staffBearer } from "#tests/helpers/members";
import { reauthFor } from "#tests/helpers/oauth";
import { admin } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const APPROVALS = "/api/v1/admin/ai/approvals";
const ACTIVITY = "/api/v1/admin/ai/activity";

async function setPolicy(values: Record<string, unknown>): Promise<void> {
    await admin()
        .table("ai_policies")
        .insert({ tenant_id: TEST_TENANT_ID, ...values })
        .onConflict("tenant_id")
        .merge(Object.keys(values));
}

/** A customer-export plan (always tier 3) requested through `grant`. */
async function exportPlan(client: Parameters<typeof grantRequest>[0], grant: TestGrant, aiNote?: string): Promise<string> {
    const res = await grantRequest(client, "post", "/api/v1/admin/mcp/plans", grant, { tool: "customers_export_preview" }).json({
        kind: "customer_export",
        tool: "customers_export_preview",
        query: {},
        fields: ["name"],
        ...(aiNote ? { ai_note: aiNote } : {}),
    });
    res.assertStatus(201);
    return res.body().data.id as string;
}

async function approve(client: Parameters<typeof grantRequest>[0], bearer: string, id: string, purpose = `ai.approve:${id}`) {
    const reauth = await reauthFor(client, bearer, purpose);
    return client.post(`${APPROVALS}/${id}/approve`).bearerToken(bearer).json({ reauth_token: reauth });
}

/**
 * Tier-3 approvals and the activity page (`docs/mcp.md` §4.5, §4.6, §7.3): who sees, approves and
 * denies a plan, the purpose-bound re-auth, the requester's bell, and the activity log with the audit
 * rows each request wrote.
 */
test.group("admin / ai approvals and activity", (group) => {
    group.each.setup(async () => {
        await resetMcp();
        await admin().from("customers").where("tenant_id", TEST_TENANT_ID).delete();
        await admin().from("admin_notifications").where("tenant_id", TEST_TENANT_ID).delete();
        await admin()
            .from("admin_audit_log")
            .where("tenant_id", TEST_TENANT_ID)
            .whereIn("entity_kind", ["ai_grant", "ai_plan"])
            .delete();
    });

    test("who may see, approve and deny (§7.3)", async ({ client, assert }) => {
        await createMember({ email: "owner@approvals.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@approvals.test", role: "admin", displayName: "Ali" });
        const staff = await createMember({ email: "staff@approvals.test", role: "staff", displayName: "Sara" });
        const otherStaff = await createMember({ email: "staff2@approvals.test", role: "staff" });
        const adminBearer = await staffBearer(adminMember);
        const staffBearerToken = await staffBearer(staff);

        const staffPlan = await exportPlan(client, await createGrant(staff), "لطفاً تأیید کنید");

        const own = await client.get(`${APPROVALS}/${staffPlan}`).bearerToken(staffBearerToken);
        own.assertStatus(200);
        own.assertAgainstApiSpec();
        assert.isFalse(own.body().data.can_approve);
        assert.equal(own.body().data.requester.name, "Sara");
        assert.equal(own.body().data.client_name, "Claude");
        assert.equal(own.body().data.ai_note, "لطفاً تأیید کنید");
        assert.equal(own.body().data.rendered.export.count, 0);

        (await client.get(`${APPROVALS}/${staffPlan}`).bearerToken(await staffBearer(otherStaff))).assertStatus(404);
        const notApprover = await approve(client, staffBearerToken, staffPlan);
        notApprover.assertStatus(403);
        assert.equal(notApprover.body().errors[0].code, "E_ROLE_REQUIRED");

        const list = await client.get(`${APPROVALS}?status=awaiting_approval`).bearerToken(adminBearer);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.lengthOf(list.body().data, 1);
        assert.isTrue(list.body().data[0].can_approve);
        const staffList = await client.get(APPROVALS).bearerToken(await staffBearer(otherStaff));
        assert.lengthOf(staffList.body().data, 0, "staff see only their own plans");

        const noReauth = await client.post(`${APPROVALS}/${staffPlan}/approve`).bearerToken(adminBearer).json({});
        noReauth.assertStatus(403);
        assert.equal(noReauth.body().errors[0].code, "E_REAUTH_REQUIRED");
        const otherPlan = await exportPlan(client, await createGrant(staff));
        const wrongPurpose = await approve(client, adminBearer, staffPlan, `ai.approve:${otherPlan}`);
        wrongPurpose.assertStatus(403);
        assert.equal(
            wrongPurpose.body().errors[0].code,
            "E_REAUTH_REQUIRED",
            "a re-auth for another plan does not approve this one",
        );

        const approved = await approve(client, adminBearer, staffPlan);
        approved.assertStatus(200);
        approved.assertAgainstApiSpec();
        assert.equal(approved.body().data.plan.status, "approved");
        assert.isNotNull(approved.body().data.plan.decided_at);
        const decided = await admin().from("admin_notifications").where("type", "ai.approval_decided");
        assert.deepEqual(
            decided.map((row) => Number(row.user_id)),
            [Number(staff.id)],
        );
        assert.equal(decided[0].params.plan, staffPlan);
        const audit = await admin().from("admin_audit_log").where("action", "ai.approval_granted").first();
        assert.equal(Number(audit.actor_user_id), Number(adminMember.id));
        assert.isNull(audit.via);

        const again = await approve(client, adminBearer, staffPlan);
        again.assertStatus(409);
        assert.equal(again.body().errors[0].code, "E_MCP_PLAN_STATE");

        const denied = await client.post(`${APPROVALS}/${otherPlan}/deny`).bearerToken(staffBearerToken);
        denied.assertStatus(200);
        denied.assertAgainstApiSpec();
        assert.equal(denied.body().data.plan.status, "denied");
        assert.equal(
            (await admin().from("admin_notifications").where("type", "ai.approval_decided")).length,
            1,
            "the requester denying their own plan gets no bell",
        );
        (await client.post(`${APPROVALS}/${otherPlan}/deny`).bearerToken(staffBearerToken)).assertStatus(409);
    });

    test("self-approval: owners always, admins only with self_approve", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@approvals.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@approvals.test", role: "admin" });
        const adminBearer = await staffBearer(adminMember);
        const adminGrant = await createGrant(adminMember);

        const first = await exportPlan(client, adminGrant);
        const refused = await approve(client, adminBearer, first);
        refused.assertStatus(403);
        assert.deepInclude(refused.body().errors[0], { code: "E_ROLE_REQUIRED" });

        await setPolicy({ self_approve: true });
        (await approve(client, adminBearer, first)).assertStatus(200);

        const ownerPlan = await exportPlan(client, await createGrant(owner));
        (await approve(client, await staffBearer(owner), ownerPlan)).assertStatus(200);
    });

    test("grants and impersonation cannot reach approvals; a passed deadline cannot be approved", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@approvals.test", role: "owner" });
        const grant = await createGrant(owner);
        const id = await exportPlan(client, grant);

        const viaGrant = await grantRequest(client, "get", `${APPROVALS}/${id}`, grant);
        assert.include([403, 404], viaGrant.status());
        (
            await client.get(APPROVALS).bearerToken(await staffBearer(owner, impersonationAbilities(1, TEST_TENANT_ID)))
        ).assertStatus(403);

        await admin()
            .from("mcp_plans")
            .where("public_id", id)
            .update({ expires_at: new Date(Date.now() - 1000) });
        const late = await approve(client, await staffBearer(owner), id);
        late.assertStatus(410);
        const read = await client.get(`${APPROVALS}/${id}`).bearerToken(await staffBearer(owner));
        assert.equal(read.body().data.plan.status, "expired");
    });

    test("activity lists each request with the audit rows it wrote; scope=all needs ai.manage", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@approvals.test", role: "owner" });
        const staff = await createMember({ email: "staff@approvals.test", role: "staff" });
        const grant = await createGrant(owner);
        const staffGrant = await createGrant(staff);
        const rid = "6f1c2b8e-0d55-4c7a-9b1f-3c9d5e7a1b2c";
        await exportPlan(client, grant);
        const plan = await grantRequest(client, "post", "/api/v1/admin/mcp/plans", grant, { rid }).json({
            kind: "customer_export",
            tool: "customers_export_preview",
            query: {},
            fields: ["name"],
        });
        plan.assertStatus(201);
        (await grantRequest(client, "get", "/api/v1/admin/mcp/context", staffGrant)).assertStatus(200);

        const ownerBearer = await staffBearer(owner);
        const mine = await client.get(ACTIVITY).bearerToken(ownerBearer);
        mine.assertStatus(200);
        mine.assertAgainstApiSpec();
        assert.lengthOf(mine.body().data, 2, "only the caller's own connections by default");
        const row = mine.body().data.find((entry: { route_name: string; changes: unknown[] }) => entry.changes.length > 0);
        assert.equal(row.route_name, "admin.mcp.plans.store");
        assert.equal(row.connection.name, "Claude");
        assert.deepInclude(row.changes[0], { action: "ai.approval_requested", entity_kind: "ai_plan" });

        const all = await client.get(`${ACTIVITY}?scope=all`).bearerToken(ownerBearer);
        assert.equal(all.body().meta.total, 3);
        const staffAll = await client.get(`${ACTIVITY}?scope=all`).bearerToken(await staffBearer(staff));
        staffAll.assertStatus(403);
        assert.equal(staffAll.body().errors[0].code, "E_ROLE_REQUIRED");
        const pii = await client.get(`${ACTIVITY}?scope=all&pii=true`).bearerToken(ownerBearer);
        assert.lengthOf(pii.body().data, 0);

        await admin()
            .table("admin_audit_log")
            .insert({
                tenant_id: TEST_TENANT_ID,
                actor_user_id: Number(owner.id),
                action: "ai.connection_revoked",
                entity_kind: "ai_grant",
                entity_id: grant.id,
                payload: JSON.stringify({ reason: "user_revoked" }),
                occurred_at: new Date(),
            });
        const events = await client.get(`${ACTIVITY}/connections`).bearerToken(ownerBearer);
        events.assertStatus(200);
        events.assertAgainstApiSpec();
        assert.lengthOf(events.body().data, 1);
        assert.deepInclude(events.body().data[0], { action: "ai.connection_revoked", detail: { reason: "user_revoked" } });
        const staffEvents = await client.get(`${ACTIVITY}/connections`).bearerToken(await staffBearer(staff));
        assert.lengthOf(staffEvents.body().data, 0);
    });
});
