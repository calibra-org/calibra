import db from "@adonisjs/lucid/services/db";
import mail from "@adonisjs/mail/services/main";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { UserFactory } from "#factories/user_factory";
import type { MessageType } from "#services/messaging/contracts";
import { messagingService } from "#services/messaging/messaging_service";
import { QUIET_HOURS_TIMEZONE } from "#services/messaging/quiet_hours";
import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import {
    clearTenantSettings,
    deliveries,
    type DeliveryRow,
    resetMessaging,
    restoreMessagingDefaults,
    setQuietHoursClock,
    setTenantSetting,
} from "#tests/helpers/messaging";
import { runInTestTenant, TEST_TENANT_ID } from "#tests/helpers/tenant";

/** Tomorrow 23:30 Tehran — inside the default window, and in the future so the hold is real. */
function lateTonight(): DateTime {
    return DateTime.now()
        .setZone(QUIET_HOURS_TIMEZONE)
        .plus({ days: 1 })
        .set({ hour: 23, minute: 30, second: 0, millisecond: 0 });
}

async function enqueue(type: MessageType, phone: string, extra: { secret?: Record<string, string> } = {}) {
    await runInTestTenant(() =>
        messagingService.enqueue({
            type,
            to: { phone, email: "night@example.com", locale: "fa" },
            params: { order_number: "1001" },
            secret: extra.secret,
            entity: { kind: "order", id: 1 },
        }),
    );
}

/** After-commit dispatch is fire-and-forget; wait until the row leaves `queued` (or give up). */
async function settled(filter: { type: string; channel: string }, timeoutMs = 3000): Promise<DeliveryRow> {
    const until = Date.now() + timeoutMs;
    for (;;) {
        const [row] = await deliveries(filter);
        if ((row && row.status !== "queued") || Date.now() > until) return row;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
}

async function setScheduledFor(id: number, at: DateTime): Promise<void> {
    await db
        .connection("postgres_admin")
        .from("message_deliveries")
        .where("id", id)
        .update({ scheduled_for: at.toUTC().toSQL() });
}

test.group("Messaging / quiet hours", (group) => {
    group.each.setup(async () => {
        await resetMessaging();
        await clearTenantSettings("notifications");
    });
    group.each.teardown(() => mail.restore());
    group.teardown(() => restoreMessagingDefaults());

    test("an order SMS created at night is held until 08:00 Tehran; its email goes out now", async ({ assert }) => {
        mail.fake();
        const now = lateTonight();
        setQuietHoursClock(now);
        await enqueue("order_placed", "09121110700");

        const email = await settled({ type: "order_placed", channel: "email" });
        assert.equal(email.status, "sent");

        const [sms] = await deliveries({ type: "order_placed", channel: "sms" });
        assert.equal(sms.status, "queued");
        assert.equal(sms.attempts, 0);
        const release = DateTime.fromJSDate(sms.scheduled_for!).setZone(QUIET_HOURS_TIMEZONE);
        assert.equal(release.toISO(), now.plus({ days: 1 }).set({ hour: 8, minute: 0 }).toISO());
        assert.lengthOf(mockSmsGateway.list({ phone: "09121110700" }), 0);
    });

    test("OTP is never held", async ({ assert }) => {
        setQuietHoursClock(lateTonight());
        await enqueue("otp", "09121110701", { secret: { code: "123456" } });
        const row = await settled({ type: "otp", channel: "sms" });
        assert.equal(row.status, "sent");
        assert.isNull(row.scheduled_for);
        assert.lengthOf(mockSmsGateway.list({ phone: "09121110701" }), 1);
    });

    test("a shop that turns quiet hours off sends at night", async ({ assert }) => {
        await setTenantSetting("notifications", "quiet_hours_enabled", false, "boolean");
        setQuietHoursClock(lateTonight());
        await enqueue("order_paid", "09121110702");
        const row = await settled({ type: "order_paid", channel: "sms" });
        assert.equal(row.status, "sent");
        assert.isNull(row.scheduled_for);
    });

    test("a custom window is honoured (13:00–16:00)", async ({ assert }) => {
        await setTenantSetting("notifications", "quiet_hours_start", "13:00");
        await setTenantSetting("notifications", "quiet_hours_end", "16:00");
        setQuietHoursClock(DateTime.now().setZone(QUIET_HOURS_TIMEZONE).plus({ days: 1 }).set({ hour: 14, minute: 0 }));
        await enqueue("order_shipped", "09121110703");
        const [sms] = await deliveries({ type: "order_shipped", channel: "sms" });
        assert.equal(sms.status, "queued");
        assert.equal(DateTime.fromJSDate(sms.scheduled_for!).setZone(QUIET_HOURS_TIMEZONE).hour, 16);
    });

    test("an early wake-up leaves the held row alone; after the release it sends", async ({ assert }) => {
        setQuietHoursClock(lateTonight());
        await enqueue("order_cancelled", "09121110704");
        const [held] = await deliveries({ type: "order_cancelled", channel: "sms" });

        await messagingService.deliverInTenant(TEST_TENANT_ID, held.id);
        const [stillHeld] = await deliveries({ type: "order_cancelled", channel: "sms" });
        assert.equal(stillHeld.status, "queued");
        assert.equal(stillHeld.attempts, 0);
        assert.lengthOf(mockSmsGateway.list({ phone: "09121110704" }), 0);

        await setScheduledFor(held.id, DateTime.utc().minus({ minutes: 1 }));
        await messagingService.deliverInTenant(TEST_TENANT_ID, held.id);
        const [released] = await deliveries({ type: "order_cancelled", channel: "sms" });
        assert.equal(released.status, "sent");
        assert.lengthOf(mockSmsGateway.list({ phone: "09121110704" }), 1);
    });

    test("the sweep re-dispatches a held row whose job was lost (restart safety)", async ({ assert }) => {
        setQuietHoursClock(lateTonight());
        await enqueue("order_refunded", "09121110705");
        const [held] = await deliveries({ type: "order_refunded", channel: "sms" });

        assert.equal(await messagingService.sweepOverdue(), 0, "a future hold is not overdue");
        await setScheduledFor(held.id, DateTime.utc().minus({ minutes: 30 }));
        assert.equal(await messagingService.sweepOverdue(), 1);
        const row = await settled({ type: "order_refunded", channel: "sms" });
        assert.equal(row.status, "sent");
    });

    test("the Sent messages log exposes the release time", async ({ client, assert }) => {
        setQuietHoursClock(lateTonight());
        await enqueue("order_placed", "09121110706");
        const admin = await UserFactory.apply("owner").create();
        const res = await client.get("/api/v1/admin/messages").qs({ "filter[]": "channel:eq:sms" }).loginAs(admin);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const row = res.body().data.find((r: { type: string }) => r.type === "order_placed");
        assert.equal(row.status, "queued");
        assert.isString(row.scheduled_for);
        assert.equal(row.sms_account, "platform");
    });
});
