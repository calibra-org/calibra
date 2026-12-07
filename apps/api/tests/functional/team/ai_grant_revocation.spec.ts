import { test } from "@japa/runner";

import type User from "#models/user";
import { setGrantRevoker } from "#services/members/membership_service";
import { createMember, staffBearer } from "#tests/helpers/members";
import { admin, reauthToken, resetTeam } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const MEMBERS = "/api/v1/admin/team/members";

/** A live personal-token grant for `member` in the test shop, inserted past RLS. */
async function grantFor(member: User): Promise<number> {
    const [row] = await admin()
        .table("oauth_grants")
        .insert({
            tenant_id: TEST_TENANT_ID,
            account_id: Number(member.accountId),
            user_id: Number(member.id),
            kind: "personal",
            access: "read",
            name: "spec",
        })
        .returning("id");
    return Number((row as { id: number | string }).id);
}

async function grantRow(id: number): Promise<{ revoked_at: Date | null; revoke_reason: string | null }> {
    return admin().from("oauth_grants").where("id", id).firstOrFail();
}

/**
 * Membership changes end the member's AI connections in the same transaction (`docs/mcp.md` §3.5):
 * removal, leaving, any demotion and an ownership transfer revoke; a promotion keeps them; a failing
 * revoke rolls the membership change back.
 */
test.group("team / ai grant revocation", (group) => {
    group.each.setup(async () => {
        await resetTeam();
        return () => {
            setGrantRevoker(null);
        };
    });

    test("removing, leaving and demoting revoke the member's grants; promoting does not", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@grants.test", role: "owner" });
        const removed = await createMember({ email: "removed@grants.test", role: "staff" });
        const leaver = await createMember({ email: "leaver@grants.test", role: "staff" });
        const demoted = await createMember({ email: "demoted@grants.test", role: "admin" });
        const promoted = await createMember({ email: "promoted@grants.test", role: "staff" });
        const grants = {
            removed: await grantFor(removed),
            leaver: await grantFor(leaver),
            demoted: await grantFor(demoted),
            promoted: await grantFor(promoted),
            owner: await grantFor(owner),
        };
        const ownerToken = await staffBearer(owner);

        (await client.delete(`${MEMBERS}/${removed.id}`).bearerToken(ownerToken).json({})).assertStatus(204);
        (await client.post("/api/v1/admin/team/leave").bearerToken(await staffBearer(leaver))).assertStatus(204);
        (await client.patch(`${MEMBERS}/${demoted.id}`).bearerToken(ownerToken).json({ role: "staff" })).assertStatus(200);
        (await client.patch(`${MEMBERS}/${promoted.id}`).bearerToken(ownerToken).json({ role: "admin" })).assertStatus(200);

        assert.equal((await grantRow(grants.removed)).revoke_reason, "member_removed");
        assert.equal((await grantRow(grants.leaver)).revoke_reason, "member_left");
        assert.equal((await grantRow(grants.demoted)).revoke_reason, "role_changed");
        assert.isNull((await grantRow(grants.promoted)).revoked_at);
        assert.isNull((await grantRow(grants.owner)).revoked_at);
    });

    test("an ownership transfer revokes the former owner's grants", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@grants.test", role: "owner" });
        const heir = await createMember({ email: "heir@grants.test", role: "admin" });
        const ownerGrant = await grantFor(owner);
        const heirGrant = await grantFor(heir);
        const bearer = await staffBearer(owner);
        const res = await client
            .post("/api/v1/admin/team/transfer-ownership")
            .bearerToken(bearer)
            .json({ member_id: Number(heir.id), reauth_token: await reauthToken(client, bearer) });
        res.assertStatus(200);
        assert.equal((await grantRow(ownerGrant)).revoke_reason, "role_changed");
        assert.isNull((await grantRow(heirGrant)).revoked_at);
    });

    test("a failing grant revoke rolls the removal back", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@grants.test", role: "owner" });
        const staff = await createMember({ email: "staff@grants.test", role: "staff" });
        const grant = await grantFor(staff);
        setGrantRevoker(async () => {
            throw new Error("revoke failed");
        });
        const res = await client
            .delete(`${MEMBERS}/${staff.id}`)
            .bearerToken(await staffBearer(owner))
            .json({});
        assert.equal(res.status(), 500);
        assert.isNull((await admin().from("users").where("id", String(staff.id)).first()).deleted_at);
        assert.isNull((await grantRow(grant)).revoked_at);
    });
});
