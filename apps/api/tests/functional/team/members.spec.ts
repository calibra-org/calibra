import { test } from "@japa/runner";

import { impersonationAbilities } from "#services/auth/impersonation";
import { createSession } from "#services/composer/session_service";
import { setSessionRevoker } from "#services/members/membership_service";
import { createMember, staffBearer } from "#tests/helpers/members";
import { admin, auditCount, liveRoleCount, reauthToken, resetTeam } from "#tests/helpers/team";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

const MEMBERS = "/api/v1/admin/team/members";
const LEAVE = "/api/v1/admin/team/leave";
const TRANSFER = "/api/v1/admin/team/transfer-ownership";

/**
 * The shop's team from its own admin (`docs/multi-workspace.md` §4.2): list, role changes (who may
 * touch whom, own role, the last owner under the membership lock, same-role no-op), removal (soft,
 * sessions revoked in the same transaction), leaving, ownership transfer with a single-use re-auth,
 * and the console impersonation refusal.
 */
test.group("team / members", (group) => {
    group.each.setup(async () => {
        await resetTeam();
        return () => {
            setSessionRevoker(null);
        };
    });

    test("401 without a token, 403 for staff, the list for admins with the caller flagged", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@team.test", role: "owner", displayName: "Owner" });
        const adminMember = await createMember({ email: "admin@team.test", role: "admin" });
        const staff = await createMember({ email: "staff@team.test", role: "staff" });

        (await client.get(MEMBERS)).assertStatus(401);
        const refused = await client.get(MEMBERS).bearerToken(await staffBearer(staff));
        refused.assertStatus(403);
        assert.equal(refused.body().errors[0].code, "E_ROLE_REQUIRED");
        assert.equal(refused.body().errors[0].required, "admin");

        const res = await client.get(MEMBERS).bearerToken(await staffBearer(adminMember));
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const rows = res.body().data as Array<{ id: number; role: string; email: string; is_you: boolean }>;
        assert.deepEqual(
            rows.map((r) => r.role),
            ["owner", "admin", "staff"],
        );
        assert.equal(rows[0]!.email, "owner@team.test");
        assert.isTrue(rows.find((r) => r.id === Number(adminMember.id))!.is_you);
        assert.isFalse(rows.find((r) => r.id === Number(owner.id))!.is_you);
    });

    test("a console impersonation token is refused on every team route", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@team.test", role: "owner" });
        const token = await staffBearer(owner, impersonationAbilities(1, TEST_TENANT_ID));
        for (const call of [
            client.get(MEMBERS).bearerToken(token),
            client.post(LEAVE).bearerToken(token),
            client.post(TRANSFER).bearerToken(token).json({ member_id: 1, reauth_token: "rat_x" }),
            client.post("/api/v1/admin/shop/close").bearerToken(token).json({ confirm_slug: "test", reauth_token: "rat_x" }),
        ]) {
            const res = await call;
            res.assertStatus(403);
            assert.equal(res.body().errors[0].code, "E_IMPERSONATION_SCOPE");
        }
    });

    test("an admin changes staff and admins, never an owner or the owner role, never itself", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@team.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@team.test", role: "admin" });
        const staff = await createMember({ email: "staff@team.test", role: "staff" });
        const token = await staffBearer(adminMember);

        const promoted = await client.patch(`${MEMBERS}/${staff.id}`).bearerToken(token).json({ role: "admin" });
        promoted.assertStatus(200);
        promoted.assertAgainstApiSpec();
        assert.deepInclude(promoted.body().data, { changed: true });
        assert.equal(promoted.body().data.member.role, "admin");

        const toOwner = await client.patch(`${MEMBERS}/${staff.id}`).bearerToken(token).json({ role: "owner" });
        toOwner.assertStatus(403);
        assert.equal(toOwner.body().errors[0].required, "owner");

        const onOwner = await client.patch(`${MEMBERS}/${owner.id}`).bearerToken(token).json({ role: "staff" });
        onOwner.assertStatus(403);
        assert.equal(onOwner.body().errors[0].required, "owner");

        const self = await client.patch(`${MEMBERS}/${adminMember.id}`).bearerToken(token).json({ role: "staff" });
        self.assertStatus(409);
        assert.equal(self.body().errors[0].code, "E_CANNOT_CHANGE_OWN_ROLE");
        assert.isString(self.body().errors[0].message);

        const missing = await client.patch(`${MEMBERS}/999999`).bearerToken(token).json({ role: "staff" });
        missing.assertStatus(404);
        assert.equal(missing.body().errors[0].code, "E_MEMBER_NOT_FOUND");

        (await client.patch(`${MEMBERS}/${staff.id}`).bearerToken(token).json({ role: "boss" })).assertStatus(422);
    });

    test("the same role is a no-op: changed false and no audit row", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@team.test", role: "owner" });
        const staff = await createMember({ email: "staff@team.test", role: "staff" });
        const res = await client
            .patch(`${MEMBERS}/${staff.id}`)
            .bearerToken(await staffBearer(owner))
            .json({ role: "staff" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.isFalse(res.body().data.changed);
        assert.equal(await auditCount(TEST_TENANT_ID, "member.role_changed"), 0);

        (
            await client
                .patch(`${MEMBERS}/${staff.id}`)
                .bearerToken(await staffBearer(owner))
                .json({ role: "admin" })
        ).assertStatus(200);
        assert.equal(await auditCount(TEST_TENANT_ID, "member.role_changed"), 1);
    });

    test("the last owner cannot be demoted or removed, and cannot leave", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@team.test", role: "owner" });
        const second = await createMember({ email: "second@team.test", role: "owner" });
        const token = await staffBearer(owner);

        (await client.patch(`${MEMBERS}/${second.id}`).bearerToken(token).json({ role: "admin" })).assertStatus(200);
        const demoteLast = await client
            .patch(`${MEMBERS}/${owner.id}`)
            .bearerToken(await staffBearer(second))
            .json({ role: "staff" });
        demoteLast.assertStatus(403);

        const leave = await client.post(LEAVE).bearerToken(token);
        leave.assertStatus(409);
        assert.equal(leave.body().errors[0].code, "E_LAST_OWNER");
        assert.equal(await liveRoleCount(TEST_TENANT_ID, "owner"), 1);
    });

    test("two owners demoting each other at once leave exactly one owner", async ({ client, assert }) => {
        const a = await createMember({ email: "a@team.test", role: "owner" });
        const b = await createMember({ email: "b@team.test", role: "owner" });
        const [tokenA, tokenB] = [await staffBearer(a), await staffBearer(b)];
        const results = await Promise.all([
            client.patch(`${MEMBERS}/${b.id}`).bearerToken(tokenA).json({ role: "admin" }),
            client.patch(`${MEMBERS}/${a.id}`).bearerToken(tokenB).json({ role: "admin" }),
        ]);
        const statuses = results.map((r) => r.status()).sort();
        assert.equal(statuses.filter((s) => s === 200).length, 1, `statuses ${statuses.join(",")}`);
        assert.equal(await liveRoleCount(TEST_TENANT_ID, "owner"), 1);
    });

    test("the last two owners leaving at once: one leaves, the other gets 409 E_LAST_OWNER", async ({ client, assert }) => {
        const a = await createMember({ email: "a@team.test", role: "owner" });
        const b = await createMember({ email: "b@team.test", role: "owner" });
        const results = await Promise.all([
            client.post(LEAVE).bearerToken(await staffBearer(a)),
            client.post(LEAVE).bearerToken(await staffBearer(b)),
        ]);
        const statuses = results.map((r) => r.status()).sort();
        assert.deepEqual(statuses, [204, 409]);
        const refused = results.find((r) => r.status() === 409)!;
        assert.equal(refused.body().errors[0].code, "E_LAST_OWNER");
        assert.equal(await liveRoleCount(TEST_TENANT_ID, "owner"), 1);
    });

    test("removing a member is soft, audited, and closes its door to the shop", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@team.test", role: "owner" });
        const staff = await createMember({ email: "staff@team.test", role: "staff" });
        const staffToken = await staffBearer(staff);
        (await client.get("/api/v1/admin/membership").bearerToken(staffToken)).assertStatus(200);
        const { session } = await runInTestTenant(() => createSession(Number(staff.id), "bazaar", undefined));

        const self = await client
            .delete(`${MEMBERS}/${owner.id}`)
            .bearerToken(await staffBearer(owner))
            .json({});
        self.assertStatus(409);
        assert.equal(self.body().errors[0].code, "E_CANNOT_REMOVE_SELF");

        (
            await client
                .delete(`${MEMBERS}/${staff.id}`)
                .bearerToken(await staffBearer(owner))
                .json({})
        ).assertStatus(204);
        const row = await admin().from("users").where("id", String(staff.id)).first();
        assert.isNotNull(row.deleted_at);
        assert.equal(row.role, "staff");
        assert.equal(await auditCount(TEST_TENANT_ID, "member.removed"), 1);
        const editor = await admin().from("composer_sessions").where("id", String(session.id)).first();
        assert.equal(editor.revoked_reason, "member_removed");
        (await client.get("/api/v1/admin/membership").bearerToken(staffToken)).assertStatus(404);
        assert.isNotNull(await admin().from("accounts").where("id", Number(staff.accountId)).first());
    });

    test("a failing session revoke rolls the removal back", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@team.test", role: "owner" });
        const staff = await createMember({ email: "staff@team.test", role: "staff" });
        setSessionRevoker(async () => {
            throw new Error("revoke failed");
        });
        const res = await client
            .delete(`${MEMBERS}/${staff.id}`)
            .bearerToken(await staffBearer(owner))
            .json({});
        assert.equal(res.status(), 500);
        const row = await admin().from("users").where("id", String(staff.id)).first();
        assert.isNull(row.deleted_at);
        assert.equal(await auditCount(TEST_TENANT_ID, "member.removed"), 0);
    });

    test("demoting an admin withdraws the invitations it can no longer grant", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@team.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@team.test", role: "admin" });
        (
            await client
                .post("/api/v1/admin/team/invitations")
                .bearerToken(await staffBearer(adminMember))
                .json({ email: "new@team.test", role: "staff" })
        ).assertStatus(201);
        (
            await client
                .patch(`${MEMBERS}/${adminMember.id}`)
                .bearerToken(await staffBearer(owner))
                .json({ role: "staff" })
        ).assertStatus(200);
        const invitation = await admin().from("invitations").where("email", "new@team.test").first();
        assert.equal(invitation.revoke_reason, "inviter_demoted");
    });

    test("any member may leave; the membership is soft-removed and audited", async ({ client, assert }) => {
        await createMember({ email: "owner@team.test", role: "owner" });
        const staff = await createMember({ email: "staff@team.test", role: "staff" });
        (await client.post(LEAVE).bearerToken(await staffBearer(staff))).assertStatus(204);
        assert.isNotNull((await admin().from("users").where("id", String(staff.id)).first()).deleted_at);
        assert.equal(await auditCount(TEST_TENANT_ID, "member.left"), 1);
    });

    test("ownership transfer needs an owner and a fresh, single-use re-auth bound to the session", async ({ client, assert }) => {
        const owner = await createMember({ email: "owner@team.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@team.test", role: "admin" });
        const ownerToken = await staffBearer(owner);

        const asAdmin = await client
            .post(TRANSFER)
            .bearerToken(await staffBearer(adminMember))
            .json({ member_id: Number(owner.id), reauth_token: "rat_nope" });
        asAdmin.assertStatus(403);
        assert.equal(asAdmin.body().errors[0].required, "owner");

        const none = await client
            .post(TRANSFER)
            .bearerToken(ownerToken)
            .json({ member_id: Number(adminMember.id), reauth_token: "rat_nope" });
        none.assertStatus(403);
        assert.equal(none.body().errors[0].code, "E_REAUTH_REQUIRED");

        const wrong = await client.post("/api/v1/staff/auth/reauth").bearerToken(ownerToken).json({ password: "nope-nope1" });
        wrong.assertStatus(422);
        assert.equal(wrong.body().errors[0].code, "E_REAUTH_FAILED");

        const otherSession = await reauthToken(client, await staffBearer(owner));
        const foreign = await client
            .post(TRANSFER)
            .bearerToken(ownerToken)
            .json({ member_id: Number(adminMember.id), reauth_token: otherSession });
        foreign.assertStatus(403);
        assert.equal(foreign.body().errors[0].code, "E_REAUTH_REQUIRED");

        const proof = await reauthToken(client, ownerToken);
        const toSelf = await client
            .post(TRANSFER)
            .bearerToken(ownerToken)
            .json({ member_id: Number(owner.id), reauth_token: proof });
        toSelf.assertStatus(422);
        assert.equal(toSelf.body().errors[0].code, "E_TRANSFER_TO_SELF");

        const fresh = await reauthToken(client, ownerToken);
        const res = await client
            .post(TRANSFER)
            .bearerToken(ownerToken)
            .json({ member_id: Number(adminMember.id), reauth_token: fresh });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const roles = Object.fromEntries((res.body().data as Array<{ id: number; role: string }>).map((m) => [m.id, m.role]));
        assert.equal(roles[Number(adminMember.id)], "owner");
        assert.equal(roles[Number(owner.id)], "admin");
        assert.equal(await auditCount(TEST_TENANT_ID, "member.ownership_transferred"), 1);

        const replay = await client
            .post(TRANSFER)
            .bearerToken(ownerToken)
            .json({ member_id: Number(adminMember.id), reauth_token: fresh });
        replay.assertStatus(403);
    });
});
