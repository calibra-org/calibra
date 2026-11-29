import { test } from "@japa/runner";

import { UserFactory } from "#factories/user_factory";
import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import { clearTenantSettings, resetMessaging, restoreMessagingDefaults } from "#tests/helpers/messaging";

const URL = "/api/v1/admin/messages";

test.group("/api/v1/admin/messages", (group) => {
    group.each.setup(() => resetMessaging());
    group.teardown(() => restoreMessagingDefaults());

    test("requires authentication", async ({ client }) => {
        (await client.get(URL)).assertStatus(401);
    });

    test("is forbidden for non-admins", async ({ client }) => {
        const shopper = await UserFactory.create();
        (await client.get(URL).loginAs(shopper)).assertStatus(403);
    });

    test("lists deliveries with masked recipients and filters by status", async ({ client, assert }) => {
        const admin = await UserFactory.apply("admin").create();
        (await client.post("/api/v1/auth/otp/request").json({ identifier: "09121110400", channel: "sms" })).assertStatus(200);
        mockSmsGateway.configure({ failNext: { kind: "out_of_credit", remaining: 1 } });
        (await client.post("/api/v1/auth/otp/request").json({ identifier: "09121110401", channel: "sms" })).assertStatus(200);

        const res = await client.get(URL).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const rows = res.body().data;
        assert.lengthOf(rows, 2);
        assert.equal(rows[0].recipient_masked, "0912****401");
        assert.notProperty(rows[0], "recipient");
        assert.notProperty(rows[0], "secret_payload");

        const failed = await client.get(URL).qs({ "filter[]": "status:eq:failed" }).loginAs(admin);
        failed.assertStatus(200);
        assert.lengthOf(failed.body().data, 1);
        assert.equal(failed.body().data[0].error_code, "out_of_credit");
    });
});

test.group("/api/v1/webhooks/sms/:provider", (group) => {
    group.each.setup(() => resetMessaging());
    group.teardown(() => restoreMessagingDefaults());

    test("rejects unknown providers and providers without delivery reports", async ({ client }) => {
        (await client.post("/api/v1/webhooks/sms/nope").form({ messageid: "1", status: "10" })).assertStatus(404);
        (await client.post("/api/v1/webhooks/sms/log").form({ messageid: "1", status: "10" })).assertStatus(404);
    });

    test("acknowledges reports for unknown message ids", async ({ client, assert }) => {
        const res = await client.post("/api/v1/webhooks/sms/kavenegar").form({ messageid: "424242", status: "10" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data, { received: 1, matched: 0 });
    });

    test("applies a GET-style report to the matching delivery", async ({ client, assert }) => {
        (await client.post("/api/v1/auth/otp/request").json({ identifier: "09121110402", channel: "sms" })).assertStatus(200);
        const id = mockSmsGateway.list({ phone: "09121110402" })[0].id;
        const res = await client.get("/api/v1/webhooks/sms/mock").qs({ messageid: String(id), status: "10" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data, { received: 1, matched: 1 });
    });
});

test.group("/api/v1/admin/settings/notifications", (group) => {
    group.each.setup(() => clearTenantSettings("notifications"));

    test("exposes and saves the notification toggles", async ({ client, assert }) => {
        const admin = await UserFactory.apply("admin").create();
        const show = await client.get("/api/v1/admin/settings/notifications").loginAs(admin);
        show.assertStatus(200);
        show.assertAgainstApiSpec();
        assert.isTrue(show.body().data.values.order_placed_sms);
        assert.isFalse(show.body().data.values.owner_new_order_email);

        const patch = await client
            .patch("/api/v1/admin/settings/notifications")
            .loginAs(admin)
            .json({ values: { order_placed_sms: false, sms_template_otp: "calibra-otp" } });
        patch.assertStatus(200);
        patch.assertAgainstApiSpec();
        assert.isFalse(patch.body().data.values.order_placed_sms);
        assert.equal(patch.body().data.values.sms_template_otp, "calibra-otp");
    });
});
