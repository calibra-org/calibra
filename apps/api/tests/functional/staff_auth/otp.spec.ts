import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { setStaffMessageSink, setStaffSmsProvider } from "#services/accounts/staff_delivery";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { createMember, staffBearer } from "#tests/helpers/members";
import { clearSignupEnv, FakeSignupSms, setSignupEnv } from "#tests/helpers/signup";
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

    test("a staging test phone signs in with its fixed code, under the usual rules, and is never texted", async ({
        client,
        assert,
        cleanup,
    }) => {
        const restoreSink = setStaffMessageSink(null);
        const sms = new FakeSignupSms();
        const restoreSms = setStaffSmsProvider(sms);
        cleanup(() => {
            restoreSms();
            restoreSink();
            clearSignupEnv();
        });
        setSignupEnv({ RAAYTI_ENV: "staging", SIGNUP_TEST_PHONES: `${PHONE}:11111` });
        await createMember({ phone: PHONE });

        (await client.post(REQUEST).json({ phone: PHONE })).assertStatus(202);
        await settle();
        assert.lengthOf(sms.sent, 0);
        (await client.post(VERIFY).json({ phone: PHONE, code: "11111" })).assertStatus(422);
        (await client.post(VERIFY).json({ phone: PHONE, code: "011111" })).assertStatus(200);
        (await client.post(VERIFY).json({ phone: PHONE, code: "011111" })).assertStatus(422);

        const other = "09125550102";
        await createMember({ phone: other });
        (await client.post(REQUEST).json({ phone: other })).assertStatus(202);
        await settle();
        assert.lengthOf(sms.sent, 1, "any other phone gets a real text");
        assert.equal(sms.sent[0].to, other);
    });

    test("a test phone without an account gets the same answer and no code", async ({ client, assert, cleanup }) => {
        cleanup(() => clearSignupEnv());
        setSignupEnv({ RAAYTI_ENV: "staging", SIGNUP_TEST_PHONES: `${PHONE}:11111` });
        (await client.post(REQUEST).json({ phone: PHONE })).assertStatus(202);
        assert.lengthOf(await admin().from("account_otp_codes").where("destination", PHONE), 0);
        (await client.post(VERIFY).json({ phone: PHONE, code: "011111" })).assertStatus(422);
    });

    test("the test phones do nothing outside staging", async ({ client, cleanup }) => {
        cleanup(() => clearSignupEnv());
        setSignupEnv({ RAAYTI_ENV: undefined, SIGNUP_TEST_PHONES: `${PHONE}:73519` });
        await createMember({ phone: PHONE });
        (await client.post(REQUEST).json({ phone: PHONE })).assertStatus(202);
        (await client.post(VERIFY).json({ phone: PHONE, code: "073519" })).assertStatus(422);
    });

    test("a driver that sends nothing is an honest 503 for every phone, account or not", async ({ client, assert, cleanup }) => {
        const restoreSink = setStaffMessageSink(null);
        const restoreSms = setStaffSmsProvider(new FakeSignupSms("log"));
        cleanup(() => {
            restoreSms();
            restoreSink();
            clearSignupEnv();
        });
        await createMember({ phone: PHONE });
        const answers = [];
        for (const phone of [PHONE, "09125550199"]) {
            const res = await client.post(REQUEST).header("Accept-Language", "fa").json({ phone });
            res.assertStatus(503);
            res.assertAgainstApiSpec();
            assert.equal(res.body().errors[0].code, "E_STAFF_SMS_UNAVAILABLE");
            assert.match(res.body().errors[0].message, /[آ-ی]/);
            answers.push(res.body().errors[0].message);
        }
        assert.equal(answers[0], answers[1]);
        assert.lengthOf(await admin().from("account_otp_codes"), 0);

        setSignupEnv({ RAAYTI_ENV: "staging", SIGNUP_TEST_PHONES: `${PHONE}:11111` });
        (await client.post(REQUEST).json({ phone: PHONE })).assertStatus(202);
        (await client.post(VERIFY).json({ phone: PHONE, code: "011111" })).assertStatus(200);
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
