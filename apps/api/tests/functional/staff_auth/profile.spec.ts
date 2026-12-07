import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";
import { createHash, randomBytes } from "node:crypto";

import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";
import { captureStaffMessages } from "#tests/helpers/staff";

const PASSWORD = "Passw0rd1!";
const admin = () => db.connection("postgres_admin");

/** The account's own settings (`/api/v1/staff/me*`, `docs/multi-workspace.md` §5.1). */
test.group("staff auth / account profile", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        await admin().from("account_otp_codes").delete();
    });

    test("display name and locale update once; the same values change nothing", async ({ client, assert }) => {
        const member = await createMember({ email: "me@profile.test", password: PASSWORD, role: "staff" });
        const token = await staffBearer(member);
        const res = await client.patch("/api/v1/staff/me").bearerToken(token).json({ display_name: "Sara", locale: "en" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(res.body().data.display_name, "Sara");
        assert.equal(res.body().data.locale, "en");
        const before = await admin().from("accounts").where("id", Number(member.accountId)).first();
        await new Promise((resolve) => setTimeout(resolve, 10));
        (await client.patch("/api/v1/staff/me").bearerToken(token).json({ display_name: "Sara", locale: "en" })).assertStatus(
            200,
        );
        const after = await admin().from("accounts").where("id", Number(member.accountId)).first();
        assert.equal(String(after.updated_at), String(before.updated_at));
        const mirrored = await admin().from("users").where("id", Number(member.id)).first();
        assert.equal(mirrored.display_name, "Sara");
    });

    test("an email change takes the current password, a code to the NEW address, then tells the old one", async ({
        client,
        assert,
    }) => {
        const capture = captureStaffMessages();
        try {
            const member = await createMember({ email: "old@profile.test", password: PASSWORD });
            await createMember({ email: "taken@profile.test", password: PASSWORD, tenantId: undefined, role: "staff" });
            const token = await staffBearer(member);

            const badPassword = await client
                .post("/api/v1/staff/me/email")
                .bearerToken(token)
                .json({ email: "new@profile.test", current_password: "nope" });
            badPassword.assertStatus(422);
            assert.equal(badPassword.body().errors[0].code, "E_CURRENT_PASSWORD_INVALID");
            const taken = await client
                .post("/api/v1/staff/me/email")
                .bearerToken(token)
                .json({ email: "taken@profile.test", current_password: PASSWORD });
            assert.equal(taken.body().errors[0].code, "E_EMAIL_TAKEN");
            const same = await client
                .post("/api/v1/staff/me/email")
                .bearerToken(token)
                .json({ email: "OLD@profile.test", current_password: PASSWORD });
            assert.equal(same.body().errors[0].code, "E_CONTACT_UNCHANGED");

            const sent = await client
                .post("/api/v1/staff/me/email")
                .bearerToken(token)
                .json({ email: "New@Profile.test", current_password: PASSWORD });
            sent.assertStatus(202);
            sent.assertAgainstApiSpec();
            assert.notInclude(sent.body().data.destination, "new@profile.test");
            const code = capture.lastCode("new@profile.test");
            const unchanged = await admin().from("accounts").where("id", Number(member.accountId)).first();
            assert.equal(unchanged.email, "old@profile.test");

            const wrong = await client
                .post("/api/v1/staff/me/email/confirm")
                .bearerToken(token)
                .json({ email: "new@profile.test", code: "000000" === code ? "111111" : "000000" });
            assert.equal(wrong.body().errors[0].code, "E_ACCOUNT_CODE_INVALID");
            const ok = await client
                .post("/api/v1/staff/me/email/confirm")
                .bearerToken(token)
                .json({ email: "new@profile.test", code });
            ok.assertStatus(200);
            assert.equal(ok.body().data.email, "new@profile.test");
            assert.isTrue(ok.body().data.email_verified);
            assert.isTrue(capture.messages.some((m) => m.kind === "contact_notice" && m.to === "old@profile.test"));
        } finally {
            capture.restore();
        }
    });

    test("an email change burns the reset and owner-invite links mailed to the old inbox", async ({ client, assert }) => {
        const capture = captureStaffMessages();
        try {
            const member = await createMember({ email: "moved@profile.test", password: PASSWORD });
            const token = await staffBearer(member);
            (await client.post("/api/v1/staff/auth/password/forgot").json({ email: "moved@profile.test" })).assertStatus(202);
            await new Promise((resolve) => setTimeout(resolve, 50));
            const reset = capture.messages.find((m) => m.kind === "reset");
            if (!reset || reset.kind !== "reset") throw new Error("no reset link");
            const invite = randomBytes(32).toString("hex");
            const now = DateTime.utc();
            await admin()
                .table("password_reset_tokens")
                .insert({
                    account_id: String(member.accountId),
                    token_hash: createHash("sha256").update(invite).digest("hex"),
                    purpose: "invite",
                    expires_at: now.plus({ days: 7 }).toJSDate(),
                    created_at: now.toJSDate(),
                    updated_at: now.toJSDate(),
                });

            (
                await client
                    .post("/api/v1/staff/me/email")
                    .bearerToken(token)
                    .json({ email: "fresh@profile.test", current_password: PASSWORD })
            ).assertStatus(202);
            (
                await client
                    .post("/api/v1/staff/me/email/confirm")
                    .bearerToken(token)
                    .json({ email: "fresh@profile.test", code: capture.lastCode("fresh@profile.test") })
            ).assertStatus(200);

            for (const link of [reset.token, invite]) {
                const res = await client.post("/api/v1/staff/auth/password/reset").json({ token: link, password: "Takeover123" });
                res.assertStatus(422);
                assert.equal(res.body().errors[0].code, "E_STAFF_RESET_INVALID");
            }
            (
                await client.post("/api/v1/staff/auth/login").json({ email: "fresh@profile.test", password: PASSWORD })
            ).assertStatus(200);
        } finally {
            capture.restore();
        }
    });

    test("a phone change proves the new number by SMS", async ({ client, assert }) => {
        const capture = captureStaffMessages();
        try {
            const member = await createMember({ email: "p@profile.test", password: PASSWORD });
            const token = await staffBearer(member);
            const invalid = await client
                .post("/api/v1/staff/me/phone")
                .bearerToken(token)
                .json({ phone: "123456", current_password: PASSWORD });
            assert.equal(invalid.body().errors[0].code, "E_STAFF_PHONE_INVALID");
            (
                await client
                    .post("/api/v1/staff/me/phone")
                    .bearerToken(token)
                    .json({ phone: "۰۹۱۲۳۴۵۶۷۸۹", current_password: PASSWORD })
            ).assertStatus(202);
            const code = capture.lastCode("09123456789");
            const ok = await client
                .post("/api/v1/staff/me/phone/confirm")
                .bearerToken(token)
                .json({ phone: "09123456789", code });
            ok.assertStatus(200);
            assert.equal(ok.body().data.phone, "09123456789");
            assert.isTrue(ok.body().data.phone_verified);
        } finally {
            capture.restore();
        }
    });

    test("an unverified current email or phone is verified in place; a verified one is unchanged", async ({ client, assert }) => {
        const capture = captureStaffMessages();
        try {
            const member = await createMember({ email: "own@profile.test", phone: "09121112233", password: PASSWORD });
            const token = await staffBearer(member);
            (await client.post("/api/v1/staff/auth/password/forgot").json({ email: "own@profile.test" })).assertStatus(202);
            await new Promise((resolve) => setTimeout(resolve, 50));
            const reset = capture.messages.find((m) => m.kind === "reset");
            if (!reset || reset.kind !== "reset") throw new Error("no reset link");
            await admin()
                .from("accounts")
                .where("id", Number(member.accountId))
                .update({ email_verified_at: null, phone_verified_at: null });

            for (const [field, value] of [
                ["email", "Own@Profile.test"],
                ["phone", "۰۹۱۲۱۱۱۲۲۳۳"],
            ] as const) {
                const sent = await client
                    .post(`/api/v1/staff/me/${field}`)
                    .bearerToken(token)
                    .json({ [field]: value, current_password: PASSWORD });
                sent.assertStatus(202);
                const destination = field === "email" ? "own@profile.test" : "09121112233";
                const ok = await client
                    .post(`/api/v1/staff/me/${field}/confirm`)
                    .bearerToken(token)
                    .json({ [field]: destination, code: capture.lastCode(destination) });
                ok.assertStatus(200);
                assert.equal(ok.body().data[field], destination);
                assert.isTrue(ok.body().data[`${field}_verified`]);

                const again = await client
                    .post(`/api/v1/staff/me/${field}`)
                    .bearerToken(token)
                    .json({ [field]: destination, current_password: PASSWORD });
                again.assertStatus(422);
                assert.equal(again.body().errors[0].code, "E_CONTACT_UNCHANGED");
            }

            assert.isFalse(capture.messages.some((m) => m.kind === "contact_notice"));
            const redeemed = await client
                .post("/api/v1/staff/auth/password/reset")
                .json({ token: reset.token, password: "Stillmine123" });
            redeemed.assertStatus(200);
        } finally {
            capture.restore();
        }
    });

    test("a password change keeps this session and signs every other device out", async ({ client, assert }) => {
        const member = await createMember({ email: "pw@profile.test", password: PASSWORD });
        const current = await staffBearer(member);
        const other = await staffBearer(member);
        const same = await client
            .post("/api/v1/staff/me/password")
            .bearerToken(current)
            .json({ current_password: PASSWORD, password: PASSWORD, password_confirmation: PASSWORD });
        assert.equal(same.body().errors[0].code, "E_PASSWORD_UNCHANGED");
        const res = await client
            .post("/api/v1/staff/me/password")
            .bearerToken(current)
            .json({ current_password: PASSWORD, password: "Newpass123", password_confirmation: "Newpass123" });
        res.assertStatus(200);
        (await client.get("/api/v1/staff/me").bearerToken(current)).assertStatus(200);
        (await client.get("/api/v1/staff/me").bearerToken(other)).assertStatus(401);
        (await client.post("/api/v1/staff/auth/login").json({ email: "pw@profile.test", password: "Newpass123" })).assertStatus(
            200,
        );
    });
});
