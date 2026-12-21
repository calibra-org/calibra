import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import type User from "#models/user";
import type { StaffMessage } from "#services/accounts/staff_delivery";
import { impersonationAbilities } from "#services/auth/impersonation";
import { setOperatorNotifierFetch } from "#services/platform/operator_notifier";
import { withShopContext } from "#services/support/operator_context";
import { sweepSla } from "#services/support/support_jobs";
import { runSupportNotify, supportNotifyConfig } from "#services/support/ticket_notifier";
import { createMember, staffBearer } from "#tests/helpers/members";
import { operatorToken } from "#tests/helpers/platform";
import { captureStaffMessages } from "#tests/helpers/staff";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

/**
 * Who hears what from Support (`docs/support.md` §2 "Notifications", §7.3): a reply that moves the
 * ticket to «منتظر پاسخ شما» or solves it texts at once and stamps the unread marker, so the SLA
 * sweep's catch-up never texts the same reply again; an SMS held over the night skips members who
 * read the reply meanwhile; per-channel switches (settle-then-persist on the API: a same value writes
 * nothing) and the per-ticket mute silence a member.
 */

const SHOP = "/api/v1/admin/support";
const CONSOLE = "/api/v1/platform/support";
const BODY = "درگاه پرداخت از دیروز خطا می‌دهد و مشتری‌ها نمی‌توانند پرداخت کنند.";
const admin = () => db.connection("postgres_admin");
/** Noon in Tehran (outside quiet hours). */
const NOON = new Date("2026-12-20T08:30:00Z");

let ops = "";

async function open(client: ApiClient, member: User): Promise<number> {
    const res = await client.post(`${SHOP}/tickets`).loginAs(member).json({ body: BODY });
    res.assertStatus(201);
    return Number(res.body().data.id);
}

async function reply(client: ApiClient, id: number, extra: Record<string, unknown> = {}): Promise<number> {
    ops ||= await operatorToken(client);
    const detail = await client.get(`${CONSOLE}/tickets/${id}`).bearerToken(ops);
    const latest = Number(detail.body().data.latest_public_message_id);
    const res = await client
        .post(`${CONSOLE}/tickets/${id}/messages`)
        .bearerToken(ops)
        .json({ body: "سلام، بررسی شد.", visibility: "public", last_seen_message_id: latest, ...extra });
    res.assertStatus(201);
    return Number(res.body().message_id);
}

const ticket = (id: number) => admin().from("support_tickets").where("id", id).firstOrFail();
const smsTo = (messages: StaffMessage[], phone: string) =>
    messages.filter((m): m is Extract<StaffMessage, { kind: "support_sms" }> => m.kind === "support_sms" && m.to === phone);

test.group("Support notifications", (group) => {
    let restoreFetch: () => void = () => undefined;
    let restoreClock: () => Date = supportNotifyConfig.clock;
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        restoreFetch = setOperatorNotifierFetch(async () => new Response("{}", { status: 200 }));
        restoreClock = supportNotifyConfig.clock;
        supportNotifyConfig.clock = () => NOON;
        ops = "";
    });
    group.each.teardown(() => {
        restoreFetch();
        supportNotifyConfig.clock = restoreClock;
    });

    test("a reply that waits on the shop texts at once and the sweep never texts it again", async ({ client, assert }) => {
        const member = await createMember({ role: "owner", phone: "09121110001" });
        const id = await open(client, member);
        const capture = captureStaffMessages();
        try {
            const messageId = await reply(client, id);
            const row = await ticket(id);
            assert.equal(row.status, "awaiting_customer");
            assert.equal(Number(row.unread_sms_message_id), messageId);
            assert.lengthOf(smsTo(capture.messages, "09121110001"), 1);

            await admin()
                .from("support_tickets")
                .where("id", id)
                .update({ last_operator_message_at: new Date(Date.now() - 20 * 60_000) });
            assert.equal((await sweepSla(new Date())).unreadSms, 0);
        } finally {
            capture.restore();
        }
    });

    test("send-and-solve texts the solved notice once; the catch-up skips solved tickets", async ({ client, assert }) => {
        const member = await createMember({ role: "owner", phone: "09121110002" });
        const id = await open(client, member);
        const capture = captureStaffMessages();
        try {
            const messageId = await reply(client, id, { then_status: "solved" });
            const row = await ticket(id);
            assert.equal(row.status, "solved");
            assert.equal(Number(row.unread_sms_message_id), messageId);
            await admin()
                .from("support_tickets")
                .where("id", id)
                .update({ last_operator_message_at: new Date(Date.now() - 20 * 60_000), unread_sms_message_id: null });
            assert.equal((await sweepSla(new Date())).unreadSms, 0);
            const texts = smsTo(capture.messages, "09121110002");
            assert.lengthOf(texts, 1);
            assert.include(texts[0]!.text, "حل شد");
        } finally {
            capture.restore();
        }
    });

    test("a second question while waiting restarts the reminder clock", async ({ client, assert }) => {
        const member = await createMember({ role: "owner" });
        const id = await open(client, member);
        await reply(client, id);
        const long = new Date(Date.now() - 2 * 86_400_000);
        await admin().from("support_tickets").where("id", id).update({ awaiting_since: long, reminded_at: long });
        await reply(client, id);
        const row = await ticket(id);
        assert.equal(row.status, "awaiting_customer");
        assert.isAbove(new Date(row.awaiting_since).getTime(), Date.now() - 60_000);
        assert.isNull(row.reminded_at);
        assert.isNotNull(row.sla_paused_since);
    });

    test("an SMS held over the night skips a member who read the reply meanwhile", async ({ client, assert }) => {
        const reader = await createMember({ role: "owner", phone: "09121110003" });
        const other = await createMember({ role: "admin", phone: "09121110004" });
        const id = await open(client, reader);
        (
            await client
                .patch(`${SHOP}/tickets/${id}`)
                .loginAs(reader)
                .json({ cc_user_ids: [Number(other.id)] })
        ).assertStatus(200);
        const messageId = await reply(client, id, { then_status: "on_hold" });
        await admin()
            .from("support_ticket_participants")
            .where("ticket_id", id)
            .where("user_id", Number(reader.id))
            .update({ last_read_message_id: messageId });
        const capture = captureStaffMessages();
        try {
            await withShopContext(TEST_TENANT_ID, () =>
                runSupportNotify({
                    kind: "sms",
                    tenantId: TEST_TENANT_ID,
                    ticketId: id,
                    moment: "replied",
                    userIds: [Number(reader.id), Number(other.id)],
                    messageId,
                }),
            );
            assert.lengthOf(smsTo(capture.messages, "09121110003"), 0);
            assert.lengthOf(smsTo(capture.messages, "09121110004"), 1);
        } finally {
            capture.restore();
        }
    });

    test("preferences: defaults, a change, a same-value no-op, refused under impersonation", async ({ client, assert }) => {
        const member = await createMember({ role: "staff" });
        (await client.get(`${SHOP}/preferences`)).assertStatus(401);
        const read = await client.get(`${SHOP}/preferences`).loginAs(member);
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        assert.deepEqual(read.body().data, { in_app: true, email: true, sms: true });

        const off = await client.patch(`${SHOP}/preferences`).loginAs(member).json({ sms: false });
        off.assertStatus(200);
        off.assertAgainstApiSpec();
        assert.deepEqual(off.body(), { data: { in_app: true, email: true, sms: false }, meta: { changed: true } });
        const again = await client.patch(`${SHOP}/preferences`).loginAs(member).json({ sms: false });
        assert.isFalse(again.body().meta.changed);
        assert.lengthOf(await admin().from("support_notification_prefs").where("tenant_id", TEST_TENANT_ID), 1);

        ops ||= await operatorToken(client);
        const operatorId = Number((await admin().from("platform_users").where("email", "ops@raayti.dev").firstOrFail()).id);
        const pinned = await staffBearer(member, impersonationAbilities(operatorId, TEST_TENANT_ID));
        const refused = await client
            .patch(`${SHOP}/preferences`)
            .header("X-Raayti-Tenant", TEST_TENANT_SLUG)
            .bearerToken(pinned)
            .json({ sms: true });
        refused.assertStatus(403);
    });

    test("SMS switched off, and a muted ticket, are never texted", async ({ client, assert }) => {
        const quiet = await createMember({ role: "owner", phone: "09121110005", email: "quiet@support.test" });
        const muted = await createMember({ role: "admin", phone: "09121110006" });
        const id = await open(client, quiet);
        (
            await client
                .patch(`${SHOP}/tickets/${id}`)
                .loginAs(quiet)
                .json({ cc_user_ids: [Number(muted.id)] })
        ).assertStatus(200);
        (await client.patch(`${SHOP}/preferences`).loginAs(quiet).json({ sms: false })).assertStatus(200);
        const mute = await client.patch(`${SHOP}/tickets/${id}`).loginAs(muted).json({ muted: true });
        mute.assertStatus(200);
        mute.assertAgainstApiSpec();
        assert.isTrue(mute.body().data.my_muted);
        assert.isTrue(mute.body().meta.changed);
        assert.isFalse((await client.patch(`${SHOP}/tickets/${id}`).loginAs(muted).json({ muted: true })).body().meta.changed);

        const capture = captureStaffMessages();
        try {
            await reply(client, id);
            assert.lengthOf(smsTo(capture.messages, "09121110005"), 0);
            assert.lengthOf(smsTo(capture.messages, "09121110006"), 0);
            assert.isTrue(capture.messages.some((m) => m.kind === "support_mail" && m.to === "quiet@support.test"));
        } finally {
            capture.restore();
        }
    });
});
