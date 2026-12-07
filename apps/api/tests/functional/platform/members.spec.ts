import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { AccountFactory } from "#factories/account_factory";
import User from "#models/user";
import { staffBearer } from "#tests/helpers/members";
import { admin, operatorToken, provisionShop, resetPlatformFixtures, uid } from "#tests/helpers/platform";
import { captureStaffMessages } from "#tests/helpers/staff";
import { invitationTokenFor } from "#tests/helpers/team";

/** Lets the after-commit mail hop settle. */
async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 25));
}

async function platformAuditCount(action: string, tenantId: number): Promise<number> {
    const row = await admin()
        .from("platform_audit_log")
        .where("action", action)
        .where("tenant_id", tenantId)
        .count("* as n")
        .first();
    return Number(row?.n ?? 0);
}

/**
 * Console → Shop → Members (`docs/multi-workspace.md` §5.1): the operator lists a shop's team,
 * attaches a verified account or invites by email, changes roles and removes members through the
 * same locked services as the shop admin (the last owner stays), and every change is audited.
 */
test.group("platform / shop members", (group) => {
    let capture: ReturnType<typeof captureStaffMessages>;
    group.each.setup(async () => {
        await resetPlatformFixtures();
        await admin().from("invitations").delete();
        capture = captureStaffMessages();
        return () => capture.restore();
    });

    test("401 without an operator token; the list shows the owner and the pending invitations", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        (await client.get(`/api/v1/platform/tenants/${shop.id}/members`)).assertStatus(401);

        const res = await client.get(`/api/v1/platform/tenants/${shop.id}/members`).bearerToken(pat);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.lengthOf(res.body().data, 1);
        assert.include(res.body().data[0], { role: "owner", email: `${slug}@owner.test` });
        assert.deepEqual(res.body().meta.invitations, []);
        (await client.get("/api/v1/platform/tenants/999999/members").bearerToken(pat)).assertStatus(404);
    });

    test("attach takes a verified account only; an unverified or unknown email is refused", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const verified = await AccountFactory.merge({ email: "verified@members.test" }).create();
        await AccountFactory.merge({ email: "unverified@members.test", emailVerifiedAt: null }).create();
        const url = `/api/v1/platform/tenants/${shop.id}/members`;

        const unverified = await client
            .post(url)
            .bearerToken(pat)
            .json({ email: "unverified@members.test", role: "admin", mode: "attach" });
        unverified.assertStatus(409);
        assert.equal(unverified.body().errors[0].code, "E_ACCOUNT_UNVERIFIED");
        const unknown = await client
            .post(url)
            .bearerToken(pat)
            .json({ email: "nobody@members.test", role: "admin", mode: "attach" });
        unknown.assertStatus(404);
        assert.equal(unknown.body().errors[0].code, "E_ACCOUNT_NOT_FOUND");

        const res = await client
            .post(url)
            .bearerToken(pat)
            .json({ email: "Verified@Members.test", role: "admin", mode: "attach" });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.member.account_id, Number(verified.id));
        assert.equal(res.body().data.member.role, "admin");
        assert.equal(await platformAuditCount("tenant.member_add", shop.id), 1);

        const again = await client
            .post(url)
            .bearerToken(pat)
            .json({ email: "verified@members.test", role: "staff", mode: "attach" });
        again.assertStatus(409);
        assert.equal(again.body().errors[0].code, "E_ALREADY_MEMBER");
    });

    test("invite mails a hashed, operator-sent invitation; resend rotates it; revoke ends it", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const res = await client
            .post(`/api/v1/platform/tenants/${shop.id}/members`)
            .bearerToken(pat)
            .json({ email: "new@members.test", role: "owner", mode: "invite" });
        await settle();
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const invitation = res.body().data.invitation;
        assert.equal(invitation.invited_by.kind, "operator");
        const first = invitationTokenFor(capture.messages, "new@members.test");
        const row = await admin().from("invitations").where("id", invitation.id).firstOrFail();
        assert.isNotNull(row.invited_by_platform_user_id);
        assert.notEqual(row.token_hash, first);
        assert.equal(await platformAuditCount("tenant.member_invite", shop.id), 1);

        const resent = await client
            .post(`/api/v1/platform/tenants/${shop.id}/invitations/${invitation.id}/resend`)
            .bearerToken(pat);
        await settle();
        resent.assertStatus(200);
        resent.assertAgainstApiSpec();
        assert.notEqual(invitationTokenFor(capture.messages, "new@members.test"), first);

        (await client.delete(`/api/v1/platform/tenants/${shop.id}/invitations/${invitation.id}`).bearerToken(pat)).assertStatus(
            204,
        );
        assert.equal((await admin().from("invitations").where("id", invitation.id).firstOrFail()).revoke_reason, "revoked");
    });

    test("role changes keep one owner; the same role is a no-op; removal is soft and audited", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const shop = await provisionShop(client, pat, uid(), { send_invite: false });
        const owner = await admin().from("users").where("tenant_id", shop.id).where("role", "owner").firstOrFail();
        const url = `/api/v1/platform/tenants/${shop.id}/members`;

        const last = await client.patch(`${url}/${owner.id}`).bearerToken(pat).json({ role: "admin" });
        last.assertStatus(409);
        assert.equal(last.body().errors[0].code, "E_LAST_OWNER");
        const lastRemove = await client.delete(`${url}/${owner.id}`).bearerToken(pat);
        lastRemove.assertStatus(409);

        const same = await client.patch(`${url}/${owner.id}`).bearerToken(pat).json({ role: "owner" });
        same.assertStatus(200);
        same.assertAgainstApiSpec();
        assert.isFalse(same.body().data.changed);
        assert.equal(await platformAuditCount("tenant.member_role", shop.id), 0);

        await AccountFactory.merge({ email: "second@members.test", emailVerifiedAt: DateTime.utc() }).create();
        const added = await client
            .post(url)
            .bearerToken(pat)
            .json({ email: "second@members.test", role: "staff", mode: "attach" });
        const memberId = added.body().data.member.id as number;
        const promoted = await client.patch(`${url}/${memberId}`).bearerToken(pat).json({ role: "owner" });
        promoted.assertStatus(200);
        assert.isTrue(promoted.body().data.changed);
        assert.equal(await platformAuditCount("tenant.member_role", shop.id), 1);

        (await client.delete(`${url}/${owner.id}`).bearerToken(pat)).assertStatus(204);
        const removed = await admin().from("users").where("id", owner.id).firstOrFail();
        assert.isNotNull(removed.deleted_at);
        assert.equal(await platformAuditCount("tenant.member_remove", shop.id), 1);
        const shopAudit = await admin()
            .from("admin_audit_log")
            .where("tenant_id", shop.id)
            .where("action", "member.removed")
            .firstOrFail();
        assert.isNotNull(shopAudit.payload.operator_id);
    });

    test("a removed member loses the shop, keeps the account, and history still names them", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slug = uid();
        const shop = await provisionShop(client, pat, slug, { send_invite: false });
        const url = `/api/v1/platform/tenants/${shop.id}/members`;
        await AccountFactory.merge({ email: "leaving@members.test", emailVerifiedAt: DateTime.utc() }).create();
        const added = await client
            .post(url)
            .bearerToken(pat)
            .json({ email: "leaving@members.test", role: "owner", mode: "attach" });
        added.assertStatus(201);
        const memberId = added.body().data.member.id as number;
        const leaving = (await User.query({ client: admin() }).where("id", memberId).firstOrFail()) as User;
        const bearer = await staffBearer(leaving);

        const [customer] = await admin()
            .table("customers")
            .insert({ tenant_id: shop.id, first_name: "Lea", last_name: "Ving" })
            .returning(["id"]);
        await admin()
            .table("customer_notes")
            .insert({ tenant_id: shop.id, customer_id: customer.id, author_user_id: memberId, body: "VIP" });

        (await client.delete(`${url}/${memberId}`).bearerToken(pat)).assertStatus(204);
        const row = await admin().from("users").where("id", memberId).firstOrFail();
        assert.isOk(await admin().from("accounts").where("id", row.account_id).first(), "the account outlives the membership");
        (await client.get("/api/v1/admin/membership").header("X-Raayti-Tenant", slug).bearerToken(bearer)).assertStatus(404);

        const remaining = (await User.query({ client: admin() })
            .where("tenant_id", shop.id)
            .where("role", "owner")
            .whereNull("deleted_at")
            .firstOrFail()) as User;
        const notes = await client
            .get(`/api/v1/admin/customers/${customer.id}/notes`)
            .header("X-Raayti-Tenant", slug)
            .bearerToken(await staffBearer(remaining));
        notes.assertStatus(200);
        assert.deepEqual(notes.body().data[0].author, { id: String(memberId), email: "leaving@members.test" });
    });
});
