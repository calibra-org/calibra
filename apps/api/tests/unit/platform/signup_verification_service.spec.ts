import limiter from "@adonisjs/limiter/services/main";
import { test } from "@japa/runner";

import { SignupError } from "#exceptions/signup_error";
import { parseTestPhones, signupConfig } from "#services/platform/signup_config";
import { signupCodeHash, signupSmsText, SignupVerificationService } from "#services/platform/signup_verification_service";
import { admin } from "#tests/helpers/platform";
import { clearSignupEnv, freshPhone, installFakeSms, resetSignupTables, setSignupEnv } from "#tests/helpers/signup";

/**
 * `SignupVerificationService` without HTTP (PLAN P8 ACCEPTANCE): the WebOTP line format, the
 * platform-wide breaker, and `SIGNUP_TEST_PHONES` honoured on staging only.
 */
async function rejection(promise: Promise<unknown>): Promise<SignupError> {
    try {
        await promise;
    } catch (error) {
        if (error instanceof SignupError) return error;
        throw error;
    }
    throw new Error("expected a SignupError");
}

test.group("Signup verification service", (group) => {
    group.each.setup(async () => {
        await limiter.clear(["memory"]);
        await resetSignupTables();
        clearSignupEnv();
        setSignupEnv({ SIGNUP_MODE: "open" });
        const fake = installFakeSms();
        return () => {
            fake.restore();
            clearSignupEnv();
        };
    });

    test("the SMS ends with the WebOTP binding for the platform apex", ({ assert }) => {
        const text = signupSmsText("04213");
        const lines = text.split("\n");
        assert.equal(lines[0], "کد تأیید رایتی: 04213");
        assert.equal(lines.at(-1), "@raayti.com #04213");
        assert.equal(lines.at(-2), "", "WebOTP wants the binding on its own last line");
        assert.equal(signupSmsText("11111", "staging.raayti.com").split("\n").at(-1), "@staging.raayti.com #11111");
    });

    test("the code hash is an HMAC bound to the phone", ({ assert }) => {
        const a = signupCodeHash("09121234567", "12345");
        assert.match(a, /^[0-9a-f]{64}$/);
        assert.notEqual(a, signupCodeHash("09121234568", "12345"));
        assert.notEqual(a, signupCodeHash("09121234567", "12346"));
    });

    test("the breaker opens after SIGNUP_SMS_HOURLY_CAP sends", async ({ assert }) => {
        setSignupEnv({ SIGNUP_SMS_HOURLY_CAP: 3 });
        for (let i = 0; i < 3; i += 1) {
            await SignupVerificationService.requestCode({ phone: freshPhone(), ip: `10.0.0.${i}` });
        }
        const error = await rejection(SignupVerificationService.requestCode({ phone: freshPhone(), ip: "10.0.0.9" }));
        assert.equal(error.status, 503);
        assert.equal(error.code, "E_SIGNUP_PAUSED");
        assert.isAtLeast(error.retryAfter ?? 0, 29 * 60);
    });

    test("staging test phones get their fixed code and no SMS", async ({ assert }) => {
        const fake = installFakeSms();
        try {
            setSignupEnv({ RAAYTI_ENV: "staging", SIGNUP_TEST_PHONES: "09120000001:11111" });
            const result = await SignupVerificationService.requestCode({ phone: "+989120000001" });
            assert.isFalse(result.dropped);
            assert.lengthOf(fake.sms.sent, 0);
            const [row] = await admin().from("signup_verifications").where("phone", "09120000001");
            assert.equal(row.code_hash, signupCodeHash("09120000001", "11111"));
            const verified = await SignupVerificationService.verifyCode({ phone: "09120000001", code: "11111" });
            assert.match(verified.token, /^svt_/);
        } finally {
            fake.restore();
        }
    });

    test("test phones are refused in production: a real code goes out over SMS", async ({ assert }) => {
        const fake = installFakeSms();
        try {
            setSignupEnv({ SIGNUP_TEST_PHONES: "09120000001:11111" });
            assert.equal(signupConfig().testPhones.size, 0, "RAAYTI_ENV unset is production");
            setSignupEnv({ RAAYTI_ENV: "production" });
            assert.equal(signupConfig().testPhones.size, 0);

            await SignupVerificationService.requestCode({ phone: "09120000001" });
            assert.lengthOf(fake.sms.sent, 1);
            const sent = fake.sms.lastCode("09120000001");
            assert.notEqual(sent, "", "a random code was texted");
            if (sent !== "11111") {
                const error = await rejection(SignupVerificationService.verifyCode({ phone: "09120000001", code: "11111" }));
                assert.equal(error.code, "E_INVALID_OTP", "the fixed staging code does not work in production");
            }
        } finally {
            fake.restore();
        }
    });

    test("malformed SIGNUP_TEST_PHONES entries are ignored, never half-applied", ({ assert }) => {
        const phones = parseTestPhones("09120000001:11111, +14155552671:22222, 09120000003:123, 09120000004:44444");
        assert.deepEqual(
            [...phones.entries()],
            [
                ["09120000001", "11111"],
                ["09120000004", "44444"],
            ],
        );
    });
});
