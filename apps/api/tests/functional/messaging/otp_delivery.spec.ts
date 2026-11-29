import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import { otpLimits } from "#services/otp_service";
import {
    clearTenantSettings,
    deliveries,
    resetMessaging,
    restoreMessagingDefaults,
    setTenantSetting,
} from "#tests/helpers/messaging";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

const REQUEST = "/api/v1/auth/otp/request";
const VERIFY = "/api/v1/auth/otp/verify";

/**
 * End-to-end OTP over the real stack: controller → OTP service → messaging engine → `mock` SMS
 * driver (the Kavenegar adapter) → HTTP → mock gateway. Each test stays within the 5/min auth
 * limiter by shrinking the OTP limits it exercises.
 */
test.group("Messaging / OTP delivery", (group) => {
    group.each.setup(async () => {
        await resetMessaging();
        await clearTenantSettings("sms");
    });
    group.teardown(() => restoreMessagingDefaults());

    test("texts the code through the mock gateway and the texted code signs in", async ({ client, assert }) => {
        const phone = "09121110100";
        const request = await client.post(REQUEST).json({ identifier: phone, channel: "sms" });
        request.assertStatus(200);
        request.assertAgainstApiSpec();

        const sms = mockSmsGateway.list({ phone })[0];
        assert.exists(sms, "the mock gateway received the SMS");
        assert.match(sms.otp ?? "", /^\d{6}$/);
        assert.include(sms.text, "Test Shop");
        assert.equal(sms.kind, "text");

        const [row] = await deliveries({ type: "otp" });
        assert.equal(row.status, "sent");
        assert.equal(row.provider, "mock");
        assert.equal(row.recipient, phone);
        assert.equal(row.provider_message_id, String(sms.id));
        assert.isNull(row.secret_payload, "the encrypted code is wiped once the SMS is accepted");

        const verify = await client.post(VERIFY).json({ identifier: phone, code: sms.otp });
        verify.assertStatus(200);
        verify.assertAgainstApiSpec();
    });

    test("normalises Persian digits and +98 numbers before handing them to the provider", async ({ client, assert }) => {
        const response = await client.post(REQUEST).json({ identifier: "+98 912 111 0101", channel: "sms" });
        response.assertStatus(200);
        assert.lengthOf(mockSmsGateway.list({ phone: "09121110101" }), 1);

        await client.post(REQUEST).json({ identifier: "۰۹۱۲۱۱۱۰۱۰۲", channel: "sms" });
        assert.lengthOf(mockSmsGateway.list({ phone: "09121110102" }), 1);
    });

    test("uses the shop's pre-approved lookup template when one is configured", async ({ client, assert }) => {
        await setTenantSetting("sms", "template_otp", "calibra-otp");
        const phone = "09121110103";
        (await client.post(REQUEST).json({ identifier: phone, channel: "sms" })).assertStatus(200);

        const sms = mockSmsGateway.list({ phone })[0];
        assert.equal(sms.kind, "template");
        assert.equal(sms.template, "calibra-otp");
        assert.match(sms.tokens[0], /^\d{6}$/);
        const [row] = await deliveries({ type: "otp" });
        assert.equal(row.template, "calibra-otp");
    });

    test("wrong codes are counted even though each 422 rolls the request back", async ({ client, assert }) => {
        otpLimits.maxAttemptsPerCode = 2;
        const phone = "09121110104";
        (await client.post(REQUEST).json({ identifier: phone, channel: "sms" })).assertStatus(200);
        const code = mockSmsGateway.list({ phone })[0].otp!;

        (await client.post(VERIFY).json({ identifier: phone, code: code === "000000" ? "111111" : "000000" })).assertStatus(422);
        (await client.post(VERIFY).json({ identifier: phone, code: code === "999999" ? "888888" : "999999" })).assertStatus(422);
        const correct = await client.post(VERIFY).json({ identifier: phone, code });
        correct.assertStatus(422);

        const row = await db
            .connection("postgres_admin")
            .from("otp_codes")
            .where("tenant_id", TEST_TENANT_ID)
            .where("identifier", phone)
            .first();
        assert.equal(Number(row.attempts), 3, "every attempt survived its request's rollback");
        assert.isNull(row.consumed_at);
    });

    test("locks the identifier after repeated wrong codes, for verify and request alike", async ({ client, assert }) => {
        otpLimits.failuresBeforeLockout = 2;
        const phone = "09121110105";
        (await client.post(REQUEST).json({ identifier: phone, channel: "sms" })).assertStatus(200);
        (await client.post(VERIFY).json({ identifier: phone, code: "000001" })).assertStatus(422);
        (await client.post(VERIFY).json({ identifier: phone, code: "000002" })).assertStatus(422);

        const locked = await client.post(VERIFY).json({ identifier: phone, code: mockSmsGateway.list({ phone })[0].otp });
        locked.assertStatus(429);
        locked.assertAgainstApiSpec();
        assert.equal(locked.body().errors[0].code, "E_OTP_LOCKED");
        assert.isAbove(Number(locked.header("retry-after")), 0);

        const request = await client.post(REQUEST).json({ identifier: phone, channel: "sms" });
        request.assertStatus(429);
        assert.equal(request.body().errors[0].code, "E_OTP_LOCKED");
    });

    test("rate-limits code requests per phone (any spelling of the number)", async ({ client, assert }) => {
        for (const spelling of ["09121110106", "+989121110106", "۰۹۱۲۱۱۱۰۱۰۶"]) {
            (await client.post(REQUEST).json({ identifier: spelling, channel: "sms" })).assertStatus(200);
        }
        const throttled = await client.post(REQUEST).json({ identifier: "9121110106", channel: "sms" });
        throttled.assertStatus(429);
        throttled.assertAgainstApiSpec();
        assert.equal(throttled.body().errors[0].code, "E_OTP_RATE_LIMITED");
        assert.lengthOf(await deliveries({ type: "otp" }), 3);
    });
});
