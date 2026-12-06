import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { UserFactory } from "#factories/user_factory";
import AdminAuditLog from "#models/admin_audit_log";
import { messagingService } from "#services/messaging/messaging_service";
import { shopWebhookToken, tenantFromWebhookToken } from "#services/messaging/sms_account";
import { DEFAULT_BASE_URLS } from "#services/messaging/sms_registry";
import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import { deliveries, resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";
import { fetchCalls, mockFetch, unmockFetch } from "#tests/helpers/mock_fetch";
import { kavenegarFixtures, smsIrFixtures } from "#tests/helpers/sms_provider_fixtures";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

const URL = "/api/v1/admin/settings/sms";
const SHOP_KEY = "shop-kavenegar-key-123";
const KAVENEGAR = DEFAULT_BASE_URLS.kavenegar;

async function storedSetting(key: string): Promise<unknown> {
    const row = await db
        .connection("postgres_admin")
        .from("settings")
        .where("tenant_id", TEST_TENANT_ID)
        .where("group_key", "sms")
        .where("key", key)
        .first();
    return row?.value;
}

/** Wait for the fire-and-forget after-commit dispatch to settle the row. */
async function settledOtp() {
    const until = Date.now() + 3000;
    for (;;) {
        const [row] = await deliveries({ type: "otp" });
        if ((row && row.status !== "queued") || Date.now() > until) return row;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
}

test.group("/api/v1/admin/settings/sms", (group) => {
    group.each.setup(() => resetMessaging());
    group.each.teardown(() => unmockFetch());
    group.teardown(() => restoreMessagingDefaults());

    test("unauthenticated → 401, shopper token → 401", async ({ client }) => {
        (await client.get(URL)).assertStatus(401);
        const customer = await UserFactory.create();
        (await client.get(URL).loginAs(customer)).assertStatus(401);
        (await client.post(`${URL}/test`).loginAs(customer).json({ to: "09121234567" })).assertStatus(401);
    });

    test("defaults to the platform account", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const res = await client.get(URL).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.isNull(data.driver);
        assert.isFalse(data.api_key_set);
        assert.equal(data.active_account, "platform");
        assert.equal(data.platform_driver, "mock");
        assert.isNull(data.webhook_url);
        assert.sameMembers(
            data.providers.map((p: { id: string }) => p.id),
            ["kavenegar", "smsir", "ghasedak"],
        );
    });

    test("saving an own account encrypts the key, masks it on read and shows the shop webhook", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const res = await client
            .patch(URL)
            .loginAs(admin)
            .json({ driver: "kavenegar", api_key: SHOP_KEY, from_number: "2000660110", template_otp: "shop-otp" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.active_account, "shop");
        assert.equal(data.api_key, "********");
        assert.isTrue(data.api_key_set);
        assert.notInclude(JSON.stringify(res.body()), SHOP_KEY);
        assert.include(
            data.webhook_url,
            `/api/v1/webhooks/sms/kavenegar?token=${encodeURIComponent(shopWebhookToken(TEST_TENANT_ID))}`,
        );

        const stored = await storedSetting("api_key");
        assert.isString(stored);
        assert.notInclude(String(stored), SHOP_KEY);

        const audit = await AdminAuditLog.query().where("action", "settings.sms.patch").firstOrFail();
        assert.notInclude(JSON.stringify(audit.payload), SHOP_KEY);
    });

    test("echoing the mask keeps the key; a provider without a key is rejected; same-value PATCH writes no audit row", async ({
        client,
        assert,
    }) => {
        const admin = await UserFactory.apply("owner").create();
        (await client.patch(URL).loginAs(admin).json({ driver: "smsir", api_key: SHOP_KEY })).assertStatus(200);
        const before = await storedSetting("api_key");
        const auditsBefore = (await AdminAuditLog.query().where("action", "settings.sms.patch")).length;

        const echo = await client.patch(URL).loginAs(admin).json({ driver: "smsir", api_key: "********" });
        echo.assertStatus(200);
        assert.equal(await storedSetting("api_key"), before);
        assert.lengthOf(await AdminAuditLog.query().where("action", "settings.sms.patch"), auditsBefore);

        (await client.patch(URL).loginAs(admin).json({ api_key: "" })).assertStatus(422);
        (await client.patch(URL).loginAs(admin).json({ driver: "mock", api_key: "x" })).assertStatus(422);
        (await client.patch(URL).loginAs(admin).json({ template_otp: "bad template!" })).assertStatus(422);

        const disconnect = await client.patch(URL).loginAs(admin).json({ driver: null });
        disconnect.assertStatus(200);
        assert.equal(disconnect.body().data.active_account, "platform");
        assert.isFalse(disconnect.body().data.api_key_set);
        assert.equal(await storedSetting("api_key"), "");
    });

    test("an OTP goes through the shop's own account with its line and template", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        (
            await client
                .patch(URL)
                .loginAs(admin)
                .json({ driver: "kavenegar", api_key: SHOP_KEY, from_number: "2000660110", template_otp: "shop-otp" })
        ).assertStatus(200);
        mockFetch({ [`${KAVENEGAR}/${SHOP_KEY}/verify/lookup.json`]: { body: kavenegarFixtures.lookupOk } });

        (await client.post("/api/v1/auth/otp/request").json({ identifier: "09121110800", channel: "sms" })).assertStatus(200);
        const row = await settledOtp();
        assert.equal(row.status, "sent");
        assert.equal(row.provider, "kavenegar");
        assert.equal(row.sms_account, "shop");
        assert.equal(row.template, "shop-otp");
        assert.equal(row.provider_message_id, "8792343");
        assert.lengthOf(mockSmsGateway.list({ phone: "09121110800" }), 0, "the platform (mock) account was not used");
        assert.equal((fetchCalls()[0].body as URLSearchParams).get("template"), "shop-otp");
    });

    test("delivery reports stay inside their account scope", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        (await client.patch(URL).loginAs(admin).json({ driver: "kavenegar", api_key: SHOP_KEY })).assertStatus(200);
        mockFetch({ [`${KAVENEGAR}/${SHOP_KEY}/sms/send.json`]: { body: kavenegarFixtures.sendOk } });
        (await client.post("/api/v1/auth/otp/request").json({ identifier: "09121110801", channel: "sms" })).assertStatus(200);
        const row = await settledOtp();
        assert.equal(row.sms_account, "shop");

        const platform = await client.post("/api/v1/webhooks/sms/kavenegar").form({ messageid: "8792343", status: "10" });
        platform.assertStatus(200);
        assert.deepEqual(platform.body().data, { received: 1, matched: 0 });

        const forged = await client
            .post("/api/v1/webhooks/sms/kavenegar")
            .qs({ token: `s${TEST_TENANT_ID}.${"x".repeat(32)}` })
            .form({ messageid: "8792343", status: "10" });
        forged.assertStatus(200);
        assert.equal(forged.body().data.matched, 0, "a forged shop token falls back to the platform scope");

        const shop = await client
            .post("/api/v1/webhooks/sms/kavenegar")
            .qs({ token: shopWebhookToken(TEST_TENANT_ID) })
            .form({ messageid: "8792343", status: "10" });
        shop.assertStatus(200);
        shop.assertAgainstApiSpec();
        assert.deepEqual(shop.body().data, { received: 1, matched: 1 });
        const [delivered] = await deliveries({ type: "otp" });
        assert.equal(delivered.status, "delivered");
    });

    test("webhook tokens are tenant-bound HMACs", ({ assert }) => {
        assert.equal(tenantFromWebhookToken(shopWebhookToken(TEST_TENANT_ID)), TEST_TENANT_ID);
        assert.isNull(tenantFromWebhookToken(shopWebhookToken(TEST_TENANT_ID).replace(`s${TEST_TENANT_ID}`, "s42")));
        assert.isNull(tenantFromWebhookToken("platform-token"));
        assert.isNull(tenantFromWebhookToken(undefined));
    });

    test("send test SMS reports the provider's verdict and credit (platform mock)", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        const res = await client.post(`${URL}/test`).loginAs(admin).json({ to: "۰۹۱۲۱۱۱۰۸۰۲" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.isTrue(data.ok);
        assert.equal(data.account, "platform");
        assert.equal(data.to_masked, "0912****802");
        assert.isString(data.message_id);
        assert.deepEqual(data.credit, { amount: 1_000_000_000, unit: "rial" });
        assert.lengthOf(mockSmsGateway.list({ phone: "09121110802" }), 1);
        assert.lengthOf(await deliveries(), 0, "a test send is not an outbox message");
        assert.isAtLeast((await AdminAuditLog.query().where("action", "settings.sms.test")).length, 1);
    });

    test("send test SMS shows a provider rejection as data, not an HTTP error", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        (
            await client.patch(URL).loginAs(admin).json({ driver: "smsir", api_key: SHOP_KEY, from_number: "30004505000017" })
        ).assertStatus(200);
        mockFetch({
            [`${DEFAULT_BASE_URLS.smsir}/send/bulk`]: { status: 400, body: smsIrFixtures.outOfCredit },
            [`${DEFAULT_BASE_URLS.smsir}/credit`]: { body: smsIrFixtures.creditOk },
        });
        const res = await client.post(`${URL}/test`).loginAs(admin).json({ to: "09121110803" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.isFalse(data.ok);
        assert.equal(data.account, "shop");
        assert.equal(data.error.kind, "out_of_credit");
        assert.equal(data.error.provider_status, "102");
        assert.deepEqual(data.credit, { amount: 165.3, unit: "credit" });
    });

    test("send test SMS validates the number and is rate limited per shop", async ({ client }) => {
        const admin = await UserFactory.apply("owner").create();
        (await client.post(`${URL}/test`).loginAs(admin).json({ to: "02188776655" })).assertStatus(422);
        for (let i = 0; i < 4; i += 1) {
            (await client.post(`${URL}/test`).loginAs(admin).json({ to: "09121110804" })).assertStatus(200);
        }
        (await client.post(`${URL}/test`).loginAs(admin).json({ to: "09121110804" })).assertStatus(429);
    });

    test("the sweep polls SMS.ir rows (no push reports) with the shop's key", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        (
            await client.patch(URL).loginAs(admin).json({ driver: "smsir", api_key: SHOP_KEY, from_number: "30004505000017" })
        ).assertStatus(200);
        mockFetch({
            [`${DEFAULT_BASE_URLS.smsir}/send/bulk`]: { body: smsIrFixtures.bulkOk },
            [`${DEFAULT_BASE_URLS.smsir}/send/86522023`]: { body: smsIrFixtures.reportOk },
        });
        (await client.post("/api/v1/auth/otp/request").json({ identifier: "09121110806", channel: "sms" })).assertStatus(200);
        const sent = await settledOtp();
        assert.equal(sent.status, "sent");
        assert.equal(await messagingService.pollPendingStatuses(), 0, "too fresh to poll");

        await db
            .connection("postgres_admin")
            .from("message_deliveries")
            .where("id", sent.id)
            .update({ sent_at: new Date(Date.now() - 5 * 60_000) });
        assert.equal(await messagingService.pollPendingStatuses(), 1);
        const [row] = await deliveries({ type: "otp" });
        assert.equal(row.status, "delivered");
        const poll = fetchCalls().find((call) => call.url.endsWith("/send/86522023"));
        assert.equal(poll?.headers["X-API-KEY"], SHOP_KEY);
    });

    test("refreshStatus polls with the row's own account", async ({ client, assert }) => {
        const admin = await UserFactory.apply("owner").create();
        (await client.patch(URL).loginAs(admin).json({ driver: "kavenegar", api_key: SHOP_KEY })).assertStatus(200);
        mockFetch({
            [`${KAVENEGAR}/${SHOP_KEY}/sms/send.json`]: { body: kavenegarFixtures.sendOk },
            [`${KAVENEGAR}/${SHOP_KEY}/sms/status.json`]: {
                body: { return: { status: 200, message: "ok" }, entries: [{ messageid: 8792343, status: 10 }] },
            },
        });
        (await client.post("/api/v1/auth/otp/request").json({ identifier: "09121110805", channel: "sms" })).assertStatus(200);
        await settledOtp();
        const { default: MessageDelivery } = await import("#models/message_delivery");
        const applied = await runInTestTenant(async () => {
            const row = await MessageDelivery.query().where("type", "otp").firstOrFail();
            return messagingService.refreshStatus(row);
        });
        assert.isTrue(applied);
        const [row] = await deliveries({ type: "otp" });
        assert.equal(row.status, "delivered");
    });
});
