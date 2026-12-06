import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { InvitationService } from "#services/members/invitation_service";
import { createMember, staffBearer } from "#tests/helpers/members";
import { captureStaffMessages } from "#tests/helpers/staff";
import { admin, auditCount, invitationTokenFor, resetTeam } from "#tests/helpers/team";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const INVITATIONS = "/api/v1/admin/team/invitations";
const LOOKUP = "/api/v1/staff/invitations/lookup";
const ACCEPT = "/api/v1/staff/invitations/accept";
const REGISTER = "/api/v1/staff/invitations/register-and-accept";

/** Invites `email` as `role` through the admin route, then lets the after-commit mail hop settle. */
async function invite(client: ApiClient, bearer: string, email: string, role = "staff") {
    const res = await client.post(INVITATIONS).bearerToken(bearer).json({ email, role });
    await settle();
    return res;
}

/** Lets the after-commit mail hop settle. */
async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 25));
}

/**
 * Team invitations end to end (`docs/multi-workspace.md` §4.2, §5.1): who may invite which role, one
 * live invitation per email, resend and revoke, the public lookup, accept by a signed-in account
 * (matching email, email mismatch, attaching an email to a phone-only account), register-and-accept,
 * token reuse and expiry, the inviter's authority re-checked at accept, the shops picker, and the
 * hourly sweep. The token only ever travels in the mail.
 */
test.group("team / invitations", (group) => {
    let capture: ReturnType<typeof captureStaffMessages>;
    group.each.setup(async () => {
        await resetTeam();
        capture = captureStaffMessages();
        return () => capture.restore();
    });

    test("401, 403 for staff, an admin invites staff and admins but not owners; mail carries the only copy of the token", async (ctx) => {
        const { assert, client } = ctx;
        const adminMember = await createMember({ email: "admin@inv.test", role: "admin", displayName: "Sara" });
        const staff = await createMember({ email: "staff@inv.test", role: "staff" });
        (await client.post(INVITATIONS).json({ email: "x@inv.test", role: "staff" })).assertStatus(401);
        (await invite(client, await staffBearer(staff), "x@inv.test")).assertStatus(403);

        const token = await staffBearer(adminMember);
        const owner = await invite(client, token, "boss@inv.test", "owner");
        owner.assertStatus(403);
        assert.equal(owner.body().errors[0].required, "owner");

        const res = await invite(client, token, "New@Inv.test", "admin");
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.email, "new@inv.test");
        assert.equal(res.body().data.status, "pending");
        assert.deepEqual(res.body().data.invited_by, { kind: "member", id: Number(adminMember.id), name: "Sara" });
        const mailed = invitationTokenFor(capture.messages, "new@inv.test");
        assert.notInclude(JSON.stringify(res.body()), mailed);
        const row = await admin().from("invitations").where("email", "new@inv.test").first();
        assert.notEqual(row.token_hash, mailed);
        assert.equal(await auditCount(TEST_TENANT_ID, "invitation.created"), 1);

        const list = await client.get(INVITATIONS).bearerToken(token);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.lengthOf(list.body().data, 1);
        assert.notInclude(JSON.stringify(list.body()), mailed);
    });

    test("one live invitation per email; a member's email is refused", async (ctx) => {
        const { assert, client } = ctx;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        await createMember({ email: "staff@inv.test", role: "staff" });
        const token = await staffBearer(owner);
        (await invite(client, token, "dup@inv.test")).assertStatus(201);
        const again = await invite(client, token, "dup@inv.test", "admin");
        again.assertStatus(409);
        assert.equal(again.body().errors[0].code, "E_INVITATION_PENDING");
        const member = await invite(client, token, "staff@inv.test");
        member.assertStatus(409);
        assert.equal(member.body().errors[0].code, "E_ALREADY_MEMBER");
    });

    test("lookup is public and read-only; register-and-accept creates a verified account and signs it in", async (ctx) => {
        const { assert, client } = ctx;
        const c = client;
        const owner = await createMember({ email: "owner@inv.test", role: "owner", displayName: "Owner" });
        (await invite(client, await staffBearer(owner), "fresh@inv.test", "admin")).assertStatus(201);
        const mailed = invitationTokenFor(capture.messages, "fresh@inv.test");

        const lookup = await c.post(LOOKUP).header("X-Raayti-Tenant", "").json({ token: mailed });
        lookup.assertStatus(200);
        lookup.assertAgainstApiSpec();
        assert.include(lookup.body().data, { email: "fresh@inv.test", role: "admin", account_exists: false, inviter: "Owner" });
        (await c.post(LOOKUP).json({ token: "short" })).assertStatus(422);
        (await c.post(LOOKUP).json({ token: "A".repeat(43) })).assertStatus(404);

        const res = await c
            .post(REGISTER)
            .json({ token: mailed, password: "Secret123", display_name: "Fresh Person", locale: "fa" });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.invitation.role, "admin");
        assert.equal(res.body().data.account.email, "fresh@inv.test");
        assert.isTrue(res.body().data.account.email_verified);
        const session = res.body().data.token.value as string;
        (await c.get("/api/v1/admin/membership").bearerToken(session)).assertStatus(200);
        assert.notInclude(JSON.stringify(res.body()), mailed);

        const reused = await c.post(LOOKUP).json({ token: mailed });
        reused.assertStatus(409);
        assert.equal(reused.body().errors[0].code, "E_INVITATION_ACCEPTED");
        (await c.post(REGISTER).json({ token: mailed, password: "Secret123", display_name: "X" })).assertStatus(409);
    });

    test("register-and-accept refuses an email a verified account already holds", async (ctx) => {
        const { assert, client } = ctx;
        const c = client;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        await createMember({ email: "taken@inv.test", role: "owner", tenantId: TEST_TENANT_ID }).then(async (m) => {
            await admin().from("users").where("id", String(m.id)).delete();
        });
        (await invite(client, await staffBearer(owner), "taken@inv.test")).assertStatus(201);
        const mailed = invitationTokenFor(capture.messages, "taken@inv.test");
        assert.isTrue((await c.post(LOOKUP).json({ token: mailed })).body().data.account_exists);
        const res = await c.post(REGISTER).json({ token: mailed, password: "Secret123", display_name: "Taken" });
        res.assertStatus(409);
        assert.equal(res.body().errors[0].code, "E_ACCOUNT_EXISTS");
        assert.isNull((await admin().from("invitations").where("email", "taken@inv.test").first()).accepted_at);
    });

    test("a signed-in account accepts with its own email; another email is a mismatch that keeps the invitation usable", async (ctx) => {
        const { assert, client } = ctx;
        const c = client;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        (await invite(client, await staffBearer(owner), "joiner@inv.test")).assertStatus(201);
        const mailed = invitationTokenFor(capture.messages, "joiner@inv.test");

        const other = await createMember({ email: "other@inv.test", role: "owner" });
        await admin().from("users").where("id", String(other.id)).delete();
        const mismatch = await c
            .post(ACCEPT)
            .bearerToken(await staffBearer(other))
            .json({ token: mailed });
        mismatch.assertStatus(403);
        assert.equal(mismatch.body().errors[0].code, "E_INVITATION_EMAIL_MISMATCH");

        const joiner = await createMember({ email: "joiner@inv.test", role: "owner" });
        await admin().from("users").where("id", String(joiner.id)).delete();
        await admin().from("accounts").where("id", Number(joiner.accountId)).update({ email_verified_at: null });
        const res = await c
            .post(ACCEPT)
            .bearerToken(await staffBearer(joiner))
            .json({ token: mailed });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.role, "staff");
        const account = await admin().from("accounts").where("id", Number(joiner.accountId)).first();
        assert.isNotNull(account.email_verified_at);
        const row = await admin().from("invitations").where("email", "joiner@inv.test").first();
        assert.equal(Number(row.accepted_by_account_id), Number(joiner.accountId));
        assert.equal(await auditCount(TEST_TENANT_ID, "invitation.accepted"), 1);

        const again = await c
            .post(ACCEPT)
            .bearerToken(await staffBearer(joiner))
            .json({ token: mailed });
        again.assertStatus(409);
    });

    test("a phone-only account takes the invited email when accepting", async (ctx) => {
        const { assert, client } = ctx;
        const c = client;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        (await invite(client, await staffBearer(owner), "phoneonly@inv.test")).assertStatus(201);
        const mailed = invitationTokenFor(capture.messages, "phoneonly@inv.test");
        const phoneOnly = await createMember({ phone: "09120000777", role: "owner" });
        await admin().from("users").where("id", String(phoneOnly.id)).delete();
        await admin().from("accounts").where("id", Number(phoneOnly.accountId)).update({ email: null, email_verified_at: null });
        const res = await c
            .post(ACCEPT)
            .bearerToken(await staffBearer(phoneOnly))
            .json({ token: mailed });
        res.assertStatus(200);
        const account = await admin().from("accounts").where("id", Number(phoneOnly.accountId)).first();
        assert.equal(account.email, "phoneonly@inv.test");
        assert.isNotNull(account.email_verified_at);
    });

    test("an expired invitation is 410 and retired; resend issues a new token and kills the old one", async (ctx) => {
        const { assert, client } = ctx;
        const c = client;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        const token = await staffBearer(owner);
        const created = await invite(client, token, "late@inv.test");
        const first = invitationTokenFor(capture.messages, "late@inv.test");

        const resent = await c.post(`${INVITATIONS}/${created.body().data.id}/resend`).bearerToken(token);
        await settle();
        resent.assertStatus(200);
        resent.assertAgainstApiSpec();
        assert.equal(resent.body().data.send_count, 2);
        const second = invitationTokenFor(capture.messages, "late@inv.test");
        assert.notEqual(first, second);
        (await c.post(LOOKUP).json({ token: first })).assertStatus(404);

        await admin()
            .from("invitations")
            .where("email", "late@inv.test")
            .update({ expires_at: DateTime.utc().minus({ minutes: 1 }).toJSDate() });
        const lookup = await c.post(LOOKUP).json({ token: second });
        lookup.assertStatus(410);
        assert.equal(lookup.body().errors[0].code, "E_INVITATION_EXPIRED");
        const joiner = await createMember({ email: "late@inv.test", role: "owner" });
        await admin().from("users").where("id", String(joiner.id)).delete();
        (
            await c
                .post(ACCEPT)
                .bearerToken(await staffBearer(joiner))
                .json({ token: second })
        ).assertStatus(410);
        const row = await admin().from("invitations").where("email", "late@inv.test").first();
        assert.equal(row.revoke_reason, "expired");
    });

    test("revoke kills the link; the inviter's authority is re-checked at accept", async (ctx) => {
        const { assert, client } = ctx;
        const c = client;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        const adminMember = await createMember({ email: "admin@inv.test", role: "admin" });
        const created = await invite(client, await staffBearer(owner), "gone@inv.test");
        const goneToken = invitationTokenFor(capture.messages, "gone@inv.test");
        (
            await c
                .delete(`${INVITATIONS}/${created.body().data.id}`)
                .bearerToken(await staffBearer(owner))
                .json({})
        ).assertStatus(204);
        (await c.post(LOOKUP).json({ token: goneToken })).assertStatus(404);
        assert.equal(await auditCount(TEST_TENANT_ID, "invitation.revoked"), 1);

        (await invite(client, await staffBearer(adminMember), "late-check@inv.test", "admin")).assertStatus(201);
        const adminToken = invitationTokenFor(capture.messages, "late-check@inv.test");
        await admin().from("users").where("id", String(adminMember.id)).update({ role: "staff" });
        const joiner = await createMember({ email: "late-check@inv.test", role: "owner" });
        await admin().from("users").where("id", String(joiner.id)).delete();
        const res = await c
            .post(ACCEPT)
            .bearerToken(await staffBearer(joiner))
            .json({ token: adminToken });
        res.assertStatus(404);
        const row = await admin().from("invitations").where("email", "late-check@inv.test").first();
        assert.isNotNull(row.revoked_at);
        assert.isNull(row.accepted_at);
    });

    test("the shops picker lists invitations to a verified email; accept by id and decline", async (ctx) => {
        const { assert, client } = ctx;
        const c = client;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        const token = await staffBearer(owner);
        (await invite(client, token, "picker@inv.test")).assertStatus(201);
        const person = await createMember({ email: "picker@inv.test", role: "owner" });
        await admin().from("users").where("id", String(person.id)).delete();
        const bearer = await staffBearer(person);

        const list = await c.get("/api/v1/staff/invitations").bearerToken(bearer);
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        assert.lengthOf(list.body().data, 1);
        assert.isFalse(list.body().meta.email_unverified);
        const id = list.body().data[0].id as number;

        await admin().from("accounts").where("id", Number(person.accountId)).update({ email_verified_at: null });
        const hidden = await c.get("/api/v1/staff/invitations").bearerToken(bearer);
        assert.lengthOf(hidden.body().data, 0);
        assert.isTrue(hidden.body().meta.email_unverified);
        const unverified = await c.post(`/api/v1/staff/invitations/${id}/accept`).bearerToken(bearer);
        unverified.assertStatus(403);
        assert.equal(unverified.body().errors[0].code, "E_EMAIL_VERIFICATION_REQUIRED");
        await admin().from("accounts").where("id", Number(person.accountId)).update({ email_verified_at: new Date() });

        const accepted = await c.post(`/api/v1/staff/invitations/${id}/accept`).bearerToken(bearer);
        accepted.assertStatus(200);
        accepted.assertAgainstApiSpec();

        (await invite(client, token, "decliner@inv.test")).assertStatus(201);
        const decliner = await createMember({ email: "decliner@inv.test", role: "owner" });
        await admin().from("users").where("id", String(decliner.id)).delete();
        const declinerBearer = await staffBearer(decliner);
        const pending = await c.get("/api/v1/staff/invitations").bearerToken(declinerBearer);
        const declineId = pending.body().data[0].id as number;
        (await c.post(`/api/v1/staff/invitations/${declineId}/decline`).bearerToken(bearer)).assertStatus(404);
        (await c.post(`/api/v1/staff/invitations/${declineId}/decline`).bearerToken(declinerBearer)).assertStatus(204);
        assert.equal((await admin().from("invitations").where("id", declineId).first()).revoke_reason, "declined");
    });

    test("a lapsed invitation is retired and replaced in one go", async (ctx) => {
        const { assert, client } = ctx;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        const token = await staffBearer(owner);
        const first = await invite(client, token, "again@inv.test");
        first.assertStatus(201);
        await admin()
            .from("invitations")
            .where("id", first.body().data.id)
            .update({ expires_at: DateTime.utc().minus({ minutes: 1 }).toJSDate() });
        const second = await invite(client, token, "again@inv.test", "admin");
        second.assertStatus(201);
        assert.notEqual(second.body().data.id, first.body().data.id);
        assert.equal((await admin().from("invitations").where("id", first.body().data.id).first()).revoke_reason, "expired");
    });

    test("register-and-accept ignores a client email and takes the address from an unverified holder", async (ctx) => {
        const { assert, client } = ctx;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        const squatter = await createMember({ email: "squat@inv.test", phone: "09120001234", role: "owner" });
        await admin().from("users").where("id", String(squatter.id)).delete();
        await admin().from("accounts").where("id", Number(squatter.accountId)).update({ email_verified_at: null });
        (await invite(client, await staffBearer(owner), "squat@inv.test")).assertStatus(201);
        const mailed = invitationTokenFor(capture.messages, "squat@inv.test");

        const res = await client
            .post(REGISTER)
            .json({ token: mailed, password: "Secret123", display_name: "Real", email: "attacker@inv.test" });
        res.assertStatus(201);
        assert.equal(res.body().data.account.email, "squat@inv.test");
        assert.notEqual(res.body().data.account.id, Number(squatter.accountId));
        const old = await admin().from("accounts").where("id", Number(squatter.accountId)).first();
        assert.isNull(old.email);
        assert.isNull(await admin().from("accounts").where("email", "attacker@inv.test").first());
    });

    test("an owner invitation from a former owner is refused at accept", async (ctx) => {
        const { assert, client } = ctx;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        const other = await createMember({ email: "other-owner@inv.test", role: "owner" });
        (await invite(client, await staffBearer(owner), "boss@inv.test", "owner")).assertStatus(201);
        const mailed = invitationTokenFor(capture.messages, "boss@inv.test");
        (
            await client
                .patch(`/api/v1/admin/team/members/${owner.id}`)
                .bearerToken(await staffBearer(other))
                .json({ role: "admin" })
        ).assertStatus(200);
        const row = await admin().from("invitations").where("email", "boss@inv.test").first();
        assert.equal(row.revoke_reason, "inviter_demoted");
        (await client.post(LOOKUP).json({ token: mailed })).assertStatus(404);
    });

    test("two concurrent accepts: one joins, the other is 409, never a 500", async (ctx) => {
        const { assert, client } = ctx;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        (await invite(client, await staffBearer(owner), "race@inv.test")).assertStatus(201);
        const mailed = invitationTokenFor(capture.messages, "race@inv.test");
        const person = await createMember({ email: "race@inv.test", role: "owner" });
        await admin().from("users").where("id", String(person.id)).delete();
        const [a, b] = [await staffBearer(person), await staffBearer(person)];
        const results = await Promise.all([
            client.post(ACCEPT).bearerToken(a).json({ token: mailed }),
            client.post(ACCEPT).bearerToken(b).json({ token: mailed }),
        ]);
        assert.deepEqual(results.map((r) => r.status()).sort(), [200, 409]);
        const rows = await admin().from("users").where("tenant_id", TEST_TENANT_ID).where("account_id", Number(person.accountId));
        assert.lengthOf(rows, 1);
    });

    test("re-joining after removal reactivates the same membership row", async (ctx) => {
        const { assert, client } = ctx;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        const staff = await createMember({ email: "back@inv.test", role: "staff" });
        const ownerToken = await staffBearer(owner);
        (await client.delete(`/api/v1/admin/team/members/${staff.id}`).bearerToken(ownerToken).json({})).assertStatus(204);
        (await invite(client, ownerToken, "back@inv.test", "admin")).assertStatus(201);
        const mailed = invitationTokenFor(capture.messages, "back@inv.test");
        const res = await client
            .post(ACCEPT)
            .bearerToken(await staffBearer(staff))
            .json({ token: mailed });
        res.assertStatus(200);
        assert.equal(res.body().data.membership_id, Number(staff.id));
        const row = await admin().from("users").where("id", String(staff.id)).first();
        assert.isNull(row.deleted_at);
        assert.equal(row.role, "admin");
    });

    test("the sweep revokes every expired pending invitation", async (ctx) => {
        const { assert, client } = ctx;
        const owner = await createMember({ email: "owner@inv.test", role: "owner" });
        (await invite(client, await staffBearer(owner), "a@inv.test")).assertStatus(201);
        (await invite(client, await staffBearer(owner), "b@inv.test")).assertStatus(201);
        await admin()
            .from("invitations")
            .where("email", "a@inv.test")
            .update({ expires_at: DateTime.utc().minus({ hours: 1 }).toJSDate() });
        assert.equal(await InvitationService.sweep(), 1);
        assert.equal((await admin().from("invitations").where("email", "a@inv.test").first()).revoke_reason, "expired");
        assert.isNull((await admin().from("invitations").where("email", "b@inv.test").first()).revoked_at);
    });
});
