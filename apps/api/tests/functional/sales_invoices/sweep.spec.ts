import cache from "@adonisjs/cache/services/main";
import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { mockSmsGateway } from "#services/mock_sms/mock_sms_gateway";
import { sweepSalesInvoices } from "#services/sales_invoices/sweep";
import { createMember } from "#tests/helpers/members";
import {
    deliveries,
    pinQuietHoursClockToNoon,
    resetMessaging,
    restoreMessagingDefaults,
    setQuietHoursClock,
    setTenantSetting,
} from "#tests/helpers/messaging";
import { resetWithMockGateway } from "#tests/helpers/mock_psp";
import {
    createDraft,
    eventTypes,
    offer,
    pay,
    resetSalesInvoices,
    SALES_INVOICES,
    sendDocument,
    storedInvoice,
} from "#tests/helpers/sales_invoices";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/** The halfway reminder (`docs/invoices.md` §9.3). */

const PHONE = "09121234567";
/** Noon in Tehran, so quiet hours are closed unless a test opens them. */
const NOON = DateTime.now().setZone("Asia/Tehran").set({ hour: 12, minute: 0, second: 0, millisecond: 0 });

const sweep = () => sweepSalesInvoices({ tenantId: TEST_TENANT_ID });

/** Puts a document's window around now: opened `ago` hours before noon, ending `left` hours after it. */
async function windowAt(id: number, ago: number, left: number): Promise<void> {
    await db
        .from("sales_invoices")
        .where("id", id)
        .update({ window_started_at: NOON.minus({ hours: ago }).toJSDate(), expires_at: NOON.plus({ hours: left }).toJSDate() });
}

async function sent(client: ApiClient, body: Record<string, unknown> = {}) {
    const owner = await createMember({ email: "owner@invoices.test" });
    const doc = await createDraft(client, owner, { buyer: { phone: PHONE }, ...body });
    const link = await sendDocument(client, owner, doc.id);
    mockSmsGateway.clear();
    return { owner, doc, ...link };
}

test.group("Sales invoice reminders", (group) => {
    group.each.setup(async () => {
        await resetSalesInvoices();
        await resetWithMockGateway();
        await resetMessaging();
        await limiter.clear(["memory"]);
        setQuietHoursClock(NOON);
        return () => {
            restoreMessagingDefaults();
            pinQuietHoursClockToNoon();
        };
    });

    test("one text halfway, with the link, and never a second", async ({ client, assert }) => {
        const { doc, url } = await sent(client);
        await windowAt(doc.id, 23, 25);
        assert.equal((await sweep()).reminded, 0, "not halfway yet");
        await windowAt(doc.id, 25, 23);
        assert.deepEqual(await sweep(), { reminded: 1, repaired: 0, failed: 0 });
        assert.equal((await sweep()).reminded, 0);
        const texts = mockSmsGateway.list({ phone: PHONE });
        assert.lengthOf(texts, 1);
        assert.include(texts[0]!.text, url);
        assert.isNotNull((await storedInvoice(doc.id)).reminder_sent_at);
        assert.lengthOf(
            (await eventTypes(doc.id)).filter((type) => type === "reminder_sent"),
            1,
        );
        const [delivery] = await deliveries({ type: "sales_invoice_reminder" });
        assert.notInclude(JSON.stringify(delivery), url.split("/i/")[1]!);
    });

    test("dropped when less than six hours are left", async ({ client, assert }) => {
        const { doc } = await sent(client);
        await windowAt(doc.id, 42, 5.9);
        assert.equal((await sweep()).reminded, 0);
        await windowAt(doc.id, 42, 6.1);
        assert.equal((await sweep()).reminded, 1);
    });

    test("waits out quiet hours and goes on the first run after them", async ({ client, assert }) => {
        const { doc } = await sent(client);
        await windowAt(doc.id, 30, 20);
        setQuietHoursClock(NOON.set({ hour: 23, minute: 30 }));
        assert.equal((await sweep()).reminded, 0);
        assert.isNull((await storedInvoice(doc.id)).reminder_sent_at);
        setQuietHoursClock(NOON);
        assert.equal((await sweep()).reminded, 1);
    });

    test("a renewal starts a new window and a new reminder", async ({ client, assert }) => {
        const { owner, doc } = await sent(client);
        await windowAt(doc.id, 25, 23);
        assert.equal((await sweep()).reminded, 1);
        (await client.post(`${SALES_INVOICES}/${doc.id}/renew`).loginAs(owner).json({ validity_hours: 48 })).assertStatus(200);
        assert.isNull((await storedInvoice(doc.id)).reminder_sent_at);
        assert.equal((await sweep()).reminded, 0);
        await windowAt(doc.id, 24.5, 23.5);
        assert.equal((await sweep()).reminded, 1);
    });

    test("skips a paying, a cancelled and an opted-out document, and a shop that turned it off", async ({ client, assert }) => {
        const offered = await offer(client);
        await windowAt(offered.doc.id, 25, 23);
        (await pay(client, offered.token, Number(offered.gateway.id))).assertStatus(200);
        const cancelled = await createDraft(client, offered.owner, { buyer: { phone: PHONE } });
        await sendDocument(client, offered.owner, cancelled.id);
        await windowAt(cancelled.id, 25, 23);
        await client.post(`${SALES_INVOICES}/${cancelled.id}/cancel`).loginAs(offered.owner).json({});
        const silent = await createDraft(client, offered.owner, { buyer: { phone: PHONE }, reminder_enabled: false });
        await sendDocument(client, offered.owner, silent.id);
        await windowAt(silent.id, 25, 23);
        assert.deepEqual(await sweep(), { reminded: 0, repaired: 0, failed: 0 });

        await db.from("sales_invoices").where("id", silent.id).update({ reminder_enabled: true });
        await setTenantSetting("sales_invoices", "reminder_enabled", false, "boolean");
        await cache.clear();
        assert.equal((await sweep()).reminded, 0);
    });

    test("goes to the number the link was texted to", async ({ client, assert }) => {
        const { doc } = await sent(client);
        await db.from("sales_invoices").where("id", doc.id).update({ sms_recipient: "+989351112233" });
        await windowAt(doc.id, 25, 23);
        assert.equal((await sweep()).reminded, 1);
        assert.lengthOf(mockSmsGateway.list({ phone: "09351112233" }), 1);
        assert.lengthOf(mockSmsGateway.list({ phone: PHONE }), 0);
    });
});
