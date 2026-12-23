import { test } from "@japa/runner";

import { signupCodeHash } from "#services/platform/signup_verification_service";
import { SIGNUP_LIMITS, signupBuckets } from "#start/limiter";
import { createMember } from "#tests/helpers/members";
import { admin, resetPlatformFixtures } from "#tests/helpers/platform";
import {
    clearSignupEnv,
    type FakeSignupSms,
    freshPhone,
    installFakeSms,
    resetSignupTables,
    setSignupEnv,
} from "#tests/helpers/signup";

/**
 * E3 `POST /api/v1/signup/otp` and E4 `POST /api/v1/signup/otp/verify` (PLAN P8.3/P8.4, design 05
 * §3.2, §3.5, §8 Phase 1): the closed-by-default gate, Iranian mobiles only, the WebOTP text, the
 * per-phone / per-IP budgets, the silent bot drop, the SMS breaker and provider failures, the
 * brute-force rules (latest code only, 5 guesses a code, 10 failures lock the phone) and the
 * enumeration guarantee. SMS goes through a fake transport.
 */
const OTP = "/api/v1/signup/otp";
const VERIFY = "/api/v1/signup/otp/verify";

async function rows(phone: string) {
    return admin().from("signup_verifications").where("phone", phone).orderBy("id", "asc");
}

/** Lets the same phone ask again without waiting out the one-a-minute budget. */
async function skipResendWait(phone: string) {
    await signupBuckets().otpPhoneMinute.delete(`signup:otp:phone:1m:${phone}`);
}

test.group("Signup / closed by default", (group) => {
    group.each.setup(async () => {
        await resetSignupTables();
        clearSignupEnv();
        const { restore } = installFakeSms();
        return restore;
    });

    test("with SIGNUP_MODE unset every signup route is 503 E_SIGNUP_PAUSED, in Persian", async ({ client, assert }) => {
        const calls = [
            client.get("/api/v1/signup/slug-check").qs({ slug: "bahar" }),
            client.post(OTP).json({ phone: "09121234567" }),
            client.post(VERIFY).json({ phone: "09121234567", code: "12345" }),
            client.post("/api/v1/signup").json({}),
        ];
        for (const call of calls) {
            const res = await call;
            res.assertStatus(503);
            assert.equal(res.body().errors[0].code, "E_SIGNUP_PAUSED");
            assert.include(res.body().errors[0].message, "ثبت‌نام");
        }
        assert.lengthOf(await admin().from("signup_verifications"), 0);
    });

    test("SIGNUP_MODE=closed is the same 503", async ({ client, assert }) => {
        setSignupEnv({ SIGNUP_MODE: "closed" });
        const res = await client.post(OTP).json({ phone: "09121234567" });
        res.assertStatus(503);
        assert.equal(res.body().errors[0].code, "E_SIGNUP_PAUSED");
    });
});

test.group("Signup / request a code", (group) => {
    let sms: FakeSignupSms;
    group.each.setup(async () => {
        await resetPlatformFixtures();
        await resetSignupTables();
        clearSignupEnv();
        setSignupEnv({ SIGNUP_MODE: "open" });
        const fake = installFakeSms();
        sms = fake.sms;
        return () => {
            fake.restore();
            clearSignupEnv();
        };
    });

    test("sends a 5-digit code with the WebOTP line and stores only its HMAC", async ({ client, assert }) => {
        const res = await client.post(OTP).json({ phone: "۰۹۱۲ ۱۲۳ ۴۵۶۷" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data, { expires_in: 120, resend_in: 60 });

        assert.lengthOf(sms.sent, 1);
        assert.equal(sms.sent[0].to, "09121234567");
        const lines = sms.sent[0].text.split("\n");
        const code = sms.lastCode("09121234567");
        assert.match(code, /^\d{5}$/);
        assert.equal(lines.at(-1), `@raayti.com #${code}`);

        const [row] = await rows("09121234567");
        assert.equal(row.code_hash, signupCodeHash("09121234567", code));
        assert.notInclude(JSON.stringify(row), `"${code}"`);
        assert.equal(row.attempts, 0);
        const ttl = new Date(row.expires_at).getTime() - Date.now();
        assert.isAbove(ttl, 100_000);
        assert.isAtMost(ttl, 120_000);
    });

    test("a number that is not an Iranian mobile is 422 E_PHONE_INVALID and sends nothing", async ({ client, assert }) => {
        for (const phone of ["+14155552671", "02188776655", "0912123"]) {
            const res = await client.post(OTP).header("Accept-Language", "fa").json({ phone });
            res.assertStatus(422);
            assert.equal(res.body().errors[0].code, "E_PHONE_INVALID");
            assert.equal(res.body().errors[0].field, "phone");
        }
        const en = await client.post(OTP).header("Accept-Language", "en").json({ phone: "+14155552671" });
        assert.include(en.body().errors[0].message, "Iranian mobile");
        assert.lengthOf(sms.sent, 0);
    });

    test("a second code within 60 s is 429 E_SIGNUP_OTP_RATE_LIMITED with Retry-After", async ({ client, assert }) => {
        const phone = freshPhone();
        (await client.post(OTP).json({ phone })).assertStatus(200);
        const res = await client.post(OTP).json({ phone });
        res.assertStatus(429);
        assert.equal(res.body().errors[0].code, "E_SIGNUP_OTP_RATE_LIMITED");
        const retry = Number(res.header("retry-after"));
        assert.isAbove(retry, 0);
        assert.isAtMost(retry, 60);
        assert.equal(res.body().errors[0].retry_after, retry);
        assert.lengthOf(sms.sent, 1);
    });

    test("a phone gets 3 codes per 10 minutes", async ({ client, assert }) => {
        const phone = freshPhone();
        for (let i = 0; i < 3; i += 1) {
            (await client.post(OTP).json({ phone })).assertStatus(200);
            await skipResendWait(phone);
        }
        const res = await client.post(OTP).json({ phone });
        res.assertStatus(429);
        assert.equal(res.body().errors[0].code, "E_SIGNUP_OTP_RATE_LIMITED");
        assert.isAbove(Number(res.header("retry-after")), 60);
        assert.lengthOf(sms.sent, 3);
    });

    test("one IP gets a set number of codes an hour across different phones", async ({ client, assert }) => {
        for (let i = 0; i < SIGNUP_LIMITS.otpIpPerHour; i += 1) {
            (await client.post(OTP).json({ phone: freshPhone() })).assertStatus(200);
        }
        const res = await client.post(OTP).json({ phone: freshPhone() });
        res.assertStatus(429);
        assert.equal(res.body().errors[0].code, "E_SIGNUP_OTP_RATE_LIMITED");
        assert.exists(res.header("retry-after"));
        assert.lengthOf(sms.sent, SIGNUP_LIMITS.otpIpPerHour);
    });

    test("a filled honeypot or a sub-2 s submit gets the same 200 and sends nothing", async ({ client, assert }) => {
        const honeypot = await client.post(OTP).json({ phone: freshPhone(), website: "https://spam.example" });
        honeypot.assertStatus(200);
        assert.deepEqual(honeypot.body().data, { expires_in: 120, resend_in: 60 });
        const fast = await client.post(OTP).json({ phone: freshPhone(), form_started_at: Date.now() });
        fast.assertStatus(200);
        assert.deepEqual(fast.body().data, { expires_in: 120, resend_in: 60 });
        assert.lengthOf(sms.sent, 0);
        assert.lengthOf(await admin().from("signup_verifications"), 0);

        (await client.post(OTP).json({ phone: freshPhone(), form_started_at: Date.now() - 10_000 })).assertStatus(200);
        assert.lengthOf(sms.sent, 1);
    });

    test("the platform-wide breaker opens at SIGNUP_SMS_HOURLY_CAP: 503 E_SIGNUP_PAUSED", async ({ client, assert }) => {
        setSignupEnv({ SIGNUP_SMS_HOURLY_CAP: 2 });
        (await client.post(OTP).json({ phone: freshPhone() })).assertStatus(200);
        (await client.post(OTP).json({ phone: freshPhone() })).assertStatus(200);
        const res = await client.post(OTP).json({ phone: freshPhone() });
        res.assertStatus(503);
        assert.equal(res.body().errors[0].code, "E_SIGNUP_PAUSED");
        assert.isAtLeast(Number(res.header("retry-after")), 60 * 29);
        assert.lengthOf(sms.sent, 2);
    });

    test("a provider failure is 503 E_SIGNUP_SMS_UNAVAILABLE and leaves no guessable code", async ({ client, assert }) => {
        const phone = freshPhone();
        sms.failNext = 1;
        const res = await client.post(OTP).json({ phone });
        res.assertStatus(503);
        assert.equal(res.body().errors[0].code, "E_SIGNUP_SMS_UNAVAILABLE");
        assert.lengthOf(await rows(phone), 0);
    });

    test("the log driver delivers nothing, so it is refused with 503 E_SIGNUP_SMS_UNAVAILABLE", async ({ client, assert }) => {
        const log = installFakeSms("log");
        try {
            const phone = freshPhone();
            const res = await client.post(OTP).json({ phone });
            res.assertStatus(503);
            assert.equal(res.body().errors[0].code, "E_SIGNUP_SMS_UNAVAILABLE");
            assert.lengthOf(log.sms.sent, 0);
            assert.lengthOf(await rows(phone), 0);
        } finally {
            log.restore();
        }
    });

    test("the answer is identical for a phone that already owns a shop (no enumeration)", async ({ client, assert }) => {
        const owner = freshPhone();
        const stranger = freshPhone();
        await createMember({ role: "owner", phone: owner });
        const a = await client.post(OTP).json({ phone: owner });
        const b = await client.post(OTP).json({ phone: stranger });
        assert.equal(a.status(), b.status());
        assert.deepEqual(a.body(), b.body());
        assert.lengthOf(sms.sent, 2);
    });
});

test.group("Signup / verify a code", (group) => {
    let sms: FakeSignupSms;
    group.each.setup(async () => {
        await resetPlatformFixtures();
        await resetSignupTables();
        clearSignupEnv();
        setSignupEnv({ SIGNUP_MODE: "open" });
        const fake = installFakeSms();
        sms = fake.sms;
        return () => {
            fake.restore();
            clearSignupEnv();
        };
    });

    test("the right code answers a single-use svt_ token for 20 minutes", async ({ client, assert }) => {
        const phone = freshPhone();
        (await client.post(OTP).json({ phone })).assertStatus(200);
        const res = await client.post(VERIFY).json({ phone, code: sms.lastCode(phone) });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.match(data.verification_token, /^svt_[A-Za-z0-9_-]{43}$/);
        assert.equal(data.phone, phone);
        assert.deepEqual(data.existing_shops, []);
        const ttl = new Date(data.expires_at).getTime() - Date.now();
        assert.isAbove(ttl, 19 * 60_000);
        assert.isAtMost(ttl, 20 * 60_000);

        const [row] = await rows(phone);
        assert.isNotNull(row.consumed_at);
        assert.isNotNull(row.verification_token_hash);
        assert.notEqual(row.verification_token_hash, data.verification_token);

        const again = await client.post(VERIFY).json({ phone, code: sms.lastCode(phone) });
        again.assertStatus(422);
        assert.equal(again.body().errors[0].code, "E_INVALID_OTP");
    });

    test("Persian digits in the code are accepted", async ({ client }) => {
        const phone = freshPhone();
        (await client.post(OTP).json({ phone })).assertStatus(200);
        const persian = sms.lastCode(phone).replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d)));
        (await client.post(VERIFY).json({ phone, code: persian })).assertStatus(200);
    });

    test("a wrong code is 422 E_INVALID_OTP; after 5 guesses the code is dead even when right", async ({ client, assert }) => {
        const phone = freshPhone();
        (await client.post(OTP).json({ phone })).assertStatus(200);
        const code = sms.lastCode(phone);
        const wrong = code === "00000" ? "11111" : "00000";
        for (let i = 0; i < 5; i += 1) {
            const res = await client.post(VERIFY).json({ phone, code: wrong });
            res.assertStatus(422);
            assert.equal(res.body().errors[0].code, "E_INVALID_OTP");
        }
        const [row] = await rows(phone);
        assert.equal(row.attempts, 5);
        (await client.post(VERIFY).json({ phone, code })).assertStatus(422);
    });

    test("10 wrong codes lock the phone: verify and request are 429 E_OTP_LOCKED", async ({ client, assert }) => {
        const phone = freshPhone();
        (await client.post(OTP).json({ phone })).assertStatus(200);
        for (let i = 0; i < 10; i += 1) {
            (await client.post(VERIFY).json({ phone, code: "99999" === sms.lastCode(phone) ? "88888" : "99999" })).assertStatus(
                422,
            );
        }
        const locked = await client.post(VERIFY).json({ phone, code: sms.lastCode(phone) });
        locked.assertStatus(429);
        assert.equal(locked.body().errors[0].code, "E_OTP_LOCKED");
        assert.isAbove(Number(locked.header("retry-after")), 60 * 14);

        await skipResendWait(phone);
        const request = await client.post(OTP).json({ phone });
        request.assertStatus(429);
        assert.equal(request.body().errors[0].code, "E_OTP_LOCKED");
    });

    test("only the latest code counts", async ({ client }) => {
        const phone = freshPhone();
        (await client.post(OTP).json({ phone })).assertStatus(200);
        const first = sms.lastCode(phone);
        await skipResendWait(phone);
        (await client.post(OTP).json({ phone })).assertStatus(200);
        const second = sms.lastCode(phone);
        if (first !== second) (await client.post(VERIFY).json({ phone, code: first })).assertStatus(422);
        (await client.post(VERIFY).json({ phone, code: second })).assertStatus(200);
    });

    test("an expired code is the same 422", async ({ client }) => {
        const phone = freshPhone();
        (await client.post(OTP).json({ phone })).assertStatus(200);
        await admin()
            .from("signup_verifications")
            .where("phone", phone)
            .update({ expires_at: new Date(Date.now() - 1000) });
        (await client.post(VERIFY).json({ phone, code: sms.lastCode(phone) })).assertStatus(422);
    });

    test("a code never issued is the same 422", async ({ client, assert }) => {
        const res = await client.post(VERIFY).json({ phone: freshPhone(), code: "12345" });
        res.assertStatus(422);
        assert.equal(res.body().errors[0].code, "E_INVALID_OTP");
    });

    test("after proof, the shops of the account holding the phone verified are listed", async ({ client, assert }) => {
        const phone = freshPhone();
        await createMember({ role: "owner", phone });
        (await client.post(OTP).json({ phone })).assertStatus(200);
        const res = await client.post(VERIFY).json({ phone, code: sms.lastCode(phone) });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const [shop] = res.body().data.existing_shops;
        assert.exists(shop);
        assert.match(shop.admin_url, /^https?:\/\//);
    });

    test("an account holding the phone unverified lists no shops", async ({ client, assert }) => {
        const phone = freshPhone();
        const member = await createMember({ role: "owner", email: `unverified-${phone}@example.test`, phone });
        await admin().from("accounts").where("id", Number(member.accountId)).update({ phone_verified_at: null });
        (await client.post(OTP).json({ phone })).assertStatus(200);
        const res = await client.post(VERIFY).json({ phone, code: sms.lastCode(phone) });
        res.assertStatus(200);
        assert.deepEqual(res.body().data.existing_shops, []);
    });
});
