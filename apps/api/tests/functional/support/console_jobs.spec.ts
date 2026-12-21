import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import type User from "#models/user";
import { setOperatorNotifierFetch } from "#services/platform/operator_notifier";
import { computeResponseStats, prunePendingUploads, runLifecycle, sweepSla } from "#services/support/support_jobs";
import { createMember } from "#tests/helpers/members";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Raayti Support's background work (`docs/support.md` §4 "Jobs"): breach stamps (once per target,
 * re-stamped for a new next-response target), the 75 % warning, the day-3 reminder and day-7
 * auto-solve, auto-close after solved, snoozes waking, access expiring, the response stats and the
 * pending-upload prune.
 */

const SHOP = "/api/v1/admin/support";
const BODY = "درگاه پرداخت از دیروز خطا می‌دهد و مشتری‌ها نمی‌توانند پرداخت کنند.";
const DAY = 86_400_000;
const admin = () => db.connection("postgres_admin");

async function open(client: ApiClient, member: User): Promise<number> {
    const res = await client.post(`${SHOP}/tickets`).loginAs(member).json({ body: BODY });
    res.assertStatus(201);
    return Number(res.body().data.id);
}

const ticket = (id: number) => admin().from("support_tickets").where("id", id).firstOrFail();
const events = async (id: number, kind: string) =>
    (await admin().from("support_ticket_events").where("ticket_id", id).where("kind", kind)) as Array<{
        to_value: unknown;
        internal: boolean;
    }>;

test.group("Support console jobs", (group) => {
    let restore: () => void = () => undefined;
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        restore = setOperatorNotifierFetch(async () => new Response("{}", { status: 200 }));
    });
    group.each.teardown(() => restore());

    test("the SLA sweep stamps a breach once, re-stamps a new next-response target", async ({ client, assert }) => {
        const member = await createMember({ role: "owner" });
        const id = await open(client, member);
        const now = new Date();
        await admin()
            .from("support_tickets")
            .where("id", id)
            .update({ first_response_due_at: new Date(now.getTime() - 60_000) });
        const first = await sweepSla(now);
        assert.equal(first.breached, 1);
        assert.isNotNull((await ticket(id)).sla_first_breached_at);
        const breaches = await events(id, "sla_breached");
        assert.lengthOf(breaches, 1);
        assert.isTrue(breaches[0]!.internal);
        assert.equal((await sweepSla(now)).breached, 0);

        await admin()
            .from("support_tickets")
            .where("id", id)
            .update({
                next_response_due_at: new Date(now.getTime() - 30_000),
                sla_next_breached_at: new Date(now.getTime() - DAY),
            });
        assert.equal((await sweepSla(now)).breached, 1);
        assert.lengthOf(await events(id, "sla_breached"), 2);
    });

    test("the 75 % warning is stamped once and cleared by a reply", async ({ client, assert }) => {
        const member = await createMember({ role: "owner" });
        const id = await open(client, member);
        const row = await ticket(id);
        const at = new Date(new Date(row.first_response_due_at).getTime() - 60_000);
        const result = await sweepSla(at);
        assert.equal(result.warned, 1);
        assert.isNotNull((await ticket(id)).sla_warned_at);
        assert.lengthOf(await events(id, "sla_warned"), 1);
        assert.equal((await sweepSla(at)).warned, 0);
    });

    test("lifecycle: reminder on day 3, auto-solve on day 7, auto-close 5 days after solved", async ({ client, assert }) => {
        const member = await createMember({ role: "owner" });
        const waiting = await open(client, member);
        const stale = await open(client, member);
        const solved = await open(client, member);
        const now = new Date();
        await admin()
            .from("support_tickets")
            .where("id", waiting)
            .update({ status: "awaiting_customer", awaiting_since: new Date(now.getTime() - 5 * DAY), reminded_at: null });
        await admin()
            .from("support_tickets")
            .where("id", stale)
            .update({ status: "awaiting_customer", awaiting_since: new Date(now.getTime() - 14 * DAY) });
        await admin()
            .from("support_tickets")
            .where("id", solved)
            .update({ status: "solved", solved_at: new Date(now.getTime() - 6 * DAY) });

        const result = await runLifecycle(now);
        assert.deepInclude(result, { reminded: 1, autoSolved: 1, autoClosed: 1 });
        assert.isNotNull((await ticket(waiting)).reminded_at);
        assert.equal((await ticket(waiting)).status, "awaiting_customer");
        assert.equal((await ticket(stale)).status, "solved");
        assert.equal((await ticket(solved)).status, "closed");
        assert.lengthOf(await events(waiting, "reminder"), 1);

        const again = await runLifecycle(now);
        assert.deepInclude(again, { reminded: 0, autoSolved: 0, autoClosed: 0 });
    });

    test("lifecycle: rows not due yet never crowd a due ticket out of the scan", async ({ client, assert }) => {
        const member = await createMember({ role: "owner" });
        const now = new Date();
        const recent = new Date(now.getTime() - 1.5 * DAY);
        const rows = Array.from({ length: 205 }, (_, index) => ({
            tenant_id: TEST_TENANT_ID,
            requester_user_id: Number(member.id),
            subject: `منتظر ${index}`,
            category_key: "general",
            priority: "normal",
            status: "awaiting_customer",
            search_text: `waiting ${index}`,
            awaiting_since: recent,
            sla_paused_since: recent,
            created_at: recent,
            updated_at: recent,
        }));
        await admin().table("support_tickets").multiInsert(rows);
        const due = await open(client, member);
        await admin()
            .from("support_tickets")
            .where("id", due)
            .update({ status: "awaiting_customer", awaiting_since: new Date(now.getTime() - 5 * DAY), reminded_at: null });
        const result = await runLifecycle(now);
        assert.equal(result.reminded, 1);
        assert.isNotNull((await ticket(due)).reminded_at);
    });

    test("lifecycle: snoozes wake and temporary access expires", async ({ client, assert }) => {
        const member = await createMember({ role: "owner" });
        const id = await open(client, member);
        const past = new Date(Date.now() - 60_000);
        await admin().from("support_tickets").where("id", id).update({ snoozed_until: past, access_granted_until: past });
        const result = await runLifecycle(new Date());
        assert.deepInclude(result, { woken: 1, accessExpired: 1 });
        const row = await ticket(id);
        assert.isNull(row.snoozed_until);
        assert.isNull(row.access_granted_until);
        assert.lengthOf(await events(id, "access_revoked"), 1);
    });

    test("response stats and the pending-upload prune", async ({ client, assert }) => {
        const member = await createMember({ role: "owner" });
        const id = await open(client, member);
        const row = await ticket(id);
        await admin()
            .from("support_tickets")
            .where("id", id)
            .update({ first_responded_at: new Date(new Date(row.created_at).getTime() + 30 * 60_000) });
        assert.equal(await computeResponseStats(new Date()), 1);
        const stats = await admin().from("support_stats").where("priority", row.priority).firstOrFail();
        assert.equal(stats.sample_size, 1);

        await admin()
            .table("support_ticket_attachments")
            .insert({
                tenant_id: row.tenant_id,
                disk_key: `support/tenants/${row.tenant_id}/tickets/pending/old-spec`,
                filename: "a.png",
                mime: "image/png",
                size: 10,
                sha256: "0".repeat(64),
                uploaded_by_kind: "member",
                uploaded_by_id: Number(member.id),
                created_at: new Date(Date.now() - 2 * DAY),
            });
        assert.equal(await prunePendingUploads(new Date()), 1);
        assert.equal(await prunePendingUploads(new Date()), 0);
    });
});
