import router from "@adonisjs/core/services/router";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import { createSmsProvider } from "#services/messaging/sms_registry";
import { mockSmsGateway, shouldRegisterMockSmsRoutes } from "#services/mock_sms/mock_sms_gateway";
import { deliveries, resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";

const REQUEST = "/api/v1/auth/otp/request";

/** Ask for an OTP — the cheapest real trigger of an SMS through the whole pipeline. */
async function sendOtp(client: ApiClient, phone: string) {
    (await client.post(REQUEST).json({ identifier: phone, channel: "sms" })).assertStatus(200);
}

test.group("Messaging / mock SMS gateway: failures, retries, delivery reports", (group) => {
    group.each.setup(() => resetMessaging());
    group.teardown(() => restoreMessagingDefaults());

    test("transient 5xx failures are retried with backoff until the gateway accepts", async ({ client, assert }) => {
        mockSmsGateway.configure({ failNext: { kind: "server_error", remaining: 2 } });
        await sendOtp(client, "09121110200");

        const [row] = await deliveries({ type: "otp" });
        assert.equal(row.status, "sent");
        assert.equal(row.attempts, 3);
        assert.lengthOf(mockSmsGateway.list({ phone: "09121110200" }), 1);
    });

    test("gives up after the attempt cap and keeps the last error", async ({ client, assert }) => {
        mockSmsGateway.configure({ failNext: { kind: "server_error", remaining: 10 } });
        await sendOtp(client, "09121110201");

        const [row] = await deliveries({ type: "otp" });
        assert.equal(row.status, "failed");
        assert.equal(row.attempts, 4);
        assert.equal(row.error_code, "server_error");
        assert.equal(row.provider_status, "500");
        assert.isNull(row.secret_payload);
    });

    for (const [kind, code, providerStatus] of [
        ["out_of_credit", "out_of_credit", "418"],
        ["unauthorized", "unauthorized", "401"],
        ["invalid_key", "unauthorized", "403"],
    ] as const) {
        test(`${kind} fails immediately without retrying`, async ({ client, assert }) => {
            mockSmsGateway.configure({ failNext: { kind, remaining: 1 } });
            await sendOtp(client, "09121110202");
            const [row] = await deliveries({ type: "otp" });
            assert.equal(row.status, "failed");
            assert.equal(row.attempts, 1);
            assert.equal(row.error_code, code);
            assert.equal(row.provider_status, providerStatus);
        });
    }

    test("magic receptor …0000 is rejected as an invalid number", async ({ client, assert }) => {
        await sendOtp(client, "09121230000");
        const [row] = await deliveries({ type: "otp" });
        assert.equal(row.status, "failed");
        assert.equal(row.error_code, "invalid_recipient");
    });

    test("delivery reports move sent messages to delivered or failed", async ({ client, assert }) => {
        await sendOtp(client, "09121110203");
        await sendOtp(client, "09121230001");
        await sendOtp(client, "09121230002");

        const flushed = await client.post("/__mock/sms/api/reports/flush");
        flushed.assertStatus(200);
        assert.equal(flushed.body().data.flushed, 3);

        const rows = await deliveries({ type: "otp" });
        const byPhone = Object.fromEntries(rows.map((row) => [row.recipient, row]));
        assert.equal(byPhone["09121110203"].status, "delivered");
        assert.equal(byPhone["09121110203"].provider_status, "10");
        assert.equal(byPhone["09121230001"].status, "failed");
        assert.equal(byPhone["09121230001"].error_code, "undelivered");
        assert.equal(byPhone["09121230002"].status, "failed");
        assert.equal(byPhone["09121230002"].error_code, "blacklisted");
    });

    test("the inbox lists messages per phone and serves the HTML page", async ({ client, assert }) => {
        await sendOtp(client, "09121110204");
        const list = await client.get("/__mock/sms/api/messages").qs({ phone: "09121110204" });
        list.assertStatus(200);
        assert.lengthOf(list.body().data, 1);
        assert.match(list.body().data[0].otp, /^\d{6}$/);

        const latest = await client.get("/__mock/sms/api/messages/latest").qs({ phone: "+989121110204" });
        latest.assertStatus(200);
        assert.equal(latest.body().data.id, list.body().data[0].id);

        const page = await client.get("/__mock/sms");
        page.assertStatus(200);
        assert.include(page.text(), "صندوق پیامک آزمایشی");
    });

    test("the gateway status endpoint speaks the Kavenegar envelope", async ({ client, assert }) => {
        await sendOtp(client, "09121110205");
        const id = mockSmsGateway.list({ phone: "09121110205" })[0].id;
        const res = await client.post("/__mock/sms/v1/mock-api-key/sms/status.json").form({ messageid: String(id) });
        res.assertStatus(200);
        assert.equal(res.body().return.status, 200);
        assert.equal(res.body().entries[0].status, 5);

        const bad = await client.post("/__mock/sms/v1/wrong-key/sms/send.json").form({ receptor: "09121110205", message: "x" });
        bad.assertStatus(403);
    });
});

test.group("Messaging / mock SMS is dev-only", () => {
    test("mock routes are registered outside production", ({ assert }) => {
        const patterns = Object.values(router.toJSON())
            .flat()
            .map((route) => route.pattern);
        assert.include(patterns, "/__mock/sms/v1/:key/sms/send.json");
        assert.isTrue(shouldRegisterMockSmsRoutes(false));
    });

    test("production never registers the mock routes and refuses the mock driver", ({ assert }) => {
        assert.isFalse(shouldRegisterMockSmsRoutes(true));
        assert.throws(() => createSmsProvider("mock", true), /not allowed in production/);
        assert.doesNotThrow(() => createSmsProvider("kavenegar", true));
        assert.doesNotThrow(() => createSmsProvider("log", true));
    });
});
