import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { impersonationAbilities } from "#services/auth/impersonation";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const admin = () => db.connection("postgres_admin");

/** The newest audit row of the test shop written by an admin action (sign-in rows left out). */
async function lastAudit(): Promise<{ actor_user_id: number | string | null; payload: Record<string, unknown> }> {
    const row = await admin()
        .from("admin_audit_log")
        .where("tenant_id", TEST_TENANT_ID)
        .whereNot("action", "like", "auth.%")
        .orderBy("id", "desc")
        .firstOrFail();
    return { actor_user_id: row.actor_user_id, payload: typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload };
}

/** Audit actors under the staff guard (`docs/multi-workspace.md` §2.3): the membership, plus the operator when impersonating. */
test.group("staff auth / audit actor", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
    });

    test("a write under an account token is audited as the membership", async ({ client, assert }) => {
        const member = await createMember({ email: "audit@staff.test", role: "admin" });
        const res = await client
            .patch("/api/v1/admin/settings/general")
            .bearerToken(await staffBearer(member))
            .json({ store_address: { postcode: "1234567890" } });
        res.assertStatus(200);
        const row = await lastAudit();
        assert.equal(Number(row.actor_user_id), Number(member.id));
        assert.notProperty(row.payload, "impersonated_by");
    });

    test("a write under a console impersonation token also names the operator", async ({ client, assert }) => {
        const member = await createMember({ email: "audit@staff.test", role: "owner" });
        const pinned = await staffBearer(member, impersonationAbilities(77, TEST_TENANT_ID));
        const res = await client
            .patch("/api/v1/admin/settings/general")
            .bearerToken(pinned)
            .json({ store_address: { postcode: "2222222222" } });
        res.assertStatus(200);
        const row = await lastAudit();
        assert.equal(Number(row.actor_user_id), Number(member.id));
        assert.equal(row.payload.impersonated_by, 77);
    });
});
