import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";
import { captureStaffMessages } from "#tests/helpers/staff";

const REQUEST = "/api/v1/staff/auth/otp/request";
const VERIFY = "/api/v1/staff/auth/otp/verify";
const PHONE = "09125550101";
const admin = () => db.connection("postgres_admin");

/** Lets the fire-and-forget code delivery land before the spec reads the sink. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

/** Phone sign-in and logout on the account surface (`docs/multi-workspace.md` §5.1). */
test.group("staff auth / phone code and logout", (group) => {
    group.each.setup(async () => {
        await truncatePhase03Tables();
        await admin().from("account_otp_codes").delete();
        const capture = captureStaffMessages();
        return () => capture.restore();
    });

    test("a code to the account's phone signs it in and verifies the phone", async ({ client, assert }) => {
        const capture = captureStaffMessages();
        try {
            const member = await createMember({ email: "otp@staff.test", phone: PHONE });
            await admin().from("accounts").where("id", Number(member.accountId)).update({ phone_verified_at: null });

            const sent = await client.post(REQUEST).header("X-Raayti-Tenant", "").json({ phone: "+989125550101" });
            sent.assertStatus(202);
            sent.assertAgainstApiSpec();
            await settle();
            const code = capture.lastCode(PHONE);

            const wrong = await client.post(VERIFY).json({ phone: PHONE, code: code === "00000" ? "11111" : "00000" });
            wrong.assertStatus(422);
            assert.equal(wrong.body().errors[0].code, "E_ACCOUNT_CODE_INVALID");

            const ok = await client.post(VERIFY).json({ phone: PHONE, code });
            ok.assertStatus(200);
            ok.assertAgainstApiSpec();
            assert.match(ok.body().data.token.value, /^act_/);
            assert.isTrue(ok.body().data.account.phone_verified);

            (await client.post(VERIFY).json({ phone: PHONE, code })).assertStatus(422);
        } finally {
            capture.restore();
        }
    });

    test("a phone no account holds gets the same 202 and nothing is stored or sent", async ({ client, assert }) => {
        const capture = captureStaffMessages();
        try {
            const res = await client.post(REQUEST).json({ phone: "09125550199" });
            res.assertStatus(202);
            await settle();
            assert.lengthOf(capture.messages, 0);
            const rows = await admin().from("account_otp_codes").where("destination", "09125550199");
            assert.lengthOf(rows, 0);
            (await client.post(VERIFY).json({ phone: "09125550199", code: "12345" })).assertStatus(422);
        } finally {
            capture.restore();
        }
    });

    test("an invalid phone is a 422", async ({ client, assert }) => {
        const res = await client.post(REQUEST).json({ phone: "12345" });
        res.assertStatus(422);
        assert.equal(res.body().errors[0].code, "E_STAFF_PHONE_INVALID");
    });

    test("codes per phone are limited", async ({ client, assert }) => {
        await createMember({ email: "otp@staff.test", phone: PHONE });
        const statuses: number[] = [];
        for (let i = 0; i < 4; i += 1) statuses.push((await client.post(REQUEST).json({ phone: PHONE })).status());
        assert.deepEqual(statuses.slice(0, 3), [202, 202, 202]);
        assert.equal(statuses[3], 429);
    });

    test("logout deletes only the current token", async ({ client }) => {
        const member = await createMember({ email: "otp@staff.test" });
        const first = await staffBearer(member);
        const second = await staffBearer(member);
        (await client.post("/api/v1/staff/auth/logout").bearerToken(first)).assertStatus(200);
        (await client.get("/api/v1/staff/me").bearerToken(first)).assertStatus(401);
        (await client.get("/api/v1/staff/me").bearerToken(second)).assertStatus(200);
        (await client.post("/api/v1/staff/auth/logout")).assertStatus(401);
    });
});
