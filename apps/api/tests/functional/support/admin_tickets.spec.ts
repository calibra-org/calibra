import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import type User from "#models/user";
import { impersonationAbilities } from "#services/auth/impersonation";
import { createShopper } from "#tests/helpers/account";
import { createMember, staffBearer } from "#tests/helpers/members";
import { dropOtherTenant, ensureOtherTenant, OTHER_TENANT_ID, OTHER_TENANT_SLUG } from "#tests/helpers/other_tenant";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Raayti Support, the shop side (`docs/support.md` §2, §5): open, list (tabs, search, counts), the
 * thread (internal notes and internal events never leak, operator names only), reply / reopen /
 * closed, follow-up, solve, escalate, rating with a same-value no-op, sharing / CC / temporary access,
 * read receipts and unread state, the undo window, the daily limit, impersonation, staff visibility
 * and two-shop isolation, plus the start flow (meta, suggest, deflection, incident follow).
 */

const BASE = "/api/v1/admin/support";
const BODY = "درگاه پرداخت از دیروز خطا می‌دهد و مشتری‌ها نمی‌توانند پرداخت کنند.";

interface Ticket {
    id: number;
    number: number;
    subject: string;
    status: string;
    priority: string;
    category_key: string;
    unread: boolean;
    shared_with_shop: boolean;
    escalated: boolean;
    reopened_count: number;
    access_granted_until: string | null;
    followup_of: { id: number; number: number } | null;
    participants: Array<{
        user_id: number;
        name: string | null;
        role: string;
        member_role: string | null;
        contact: string | null;
        last_read_message_id: number | null;
    }>;
    messages: Array<{
        id: number;
        author_kind: string;
        body: string;
        agent: { name: string | null; first_name: string | null } | null;
        seen_by: Array<{ user_id: number }>;
    }>;
    events: Array<{ kind: string; payload: Record<string, unknown> }>;
    csat: { face: string | null };
    can: Record<string, unknown>;
}

const dataOf = <T>(body: unknown) => (body as { data: T }).data;
const codeOf = (body: unknown) => (body as { errors: Array<{ code: string }> }).errors[0]?.code;

let operatorId = 0;

async function ensureOperator(): Promise<number> {
    const admin = db.connection("postgres_admin");
    await admin.from("platform_users").where("email", "support-spec@raayti.test").delete();
    const [row] = (await admin
        .table("platform_users")
        .insert({ email: "support-spec@raayti.test", name: "مریم احمدی", password_hash: "x", role: "staff" })
        .returning("id")) as Array<{ id: number }>;
    return Number(row!.id);
}

async function open(client: ApiClient, member: User, body: Record<string, unknown> = {}): Promise<Ticket> {
    const res = await client
        .post(`${BASE}/tickets`)
        .loginAs(member)
        .json({ body: BODY, ...body });
    res.assertStatus(201);
    return dataOf<Ticket>(res.body());
}

/** An operator message straight into the thread (the console side ships later). */
async function operatorMessage(
    ticketId: number,
    opts: { internal?: boolean; body?: string; tenantId?: number } = {},
): Promise<number> {
    const [row] = (await db
        .connection("postgres_admin")
        .table("support_ticket_messages")
        .insert({
            tenant_id: opts.tenantId ?? TEST_TENANT_ID,
            ticket_id: ticketId,
            author_kind: "operator",
            author_platform_user_id: operatorId,
            visibility: opts.internal ? "internal" : "public",
            body: opts.body ?? "سلام، بررسی می‌کنیم.",
            body_text: opts.body ?? "سلام، بررسی می‌کنیم.",
            source: "console",
        })
        .returning("id")) as Array<{ id: number }>;
    return Number(row!.id);
}

async function setStatus(ticketId: number, status: string): Promise<void> {
    const now = DateTime.utc().toSQL()!;
    await db
        .connection("postgres_admin")
        .from("support_tickets")
        .where("id", ticketId)
        .update({
            status,
            solved_at: status === "solved" || status === "closed" ? now : null,
            closed_at: status === "closed" ? now : null,
        });
}

test.group("Admin support tickets", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        await ensureOtherTenant();
        operatorId = await ensureOperator();
    });
    group.teardown(async () => {
        await db.connection("postgres_admin").from("platform_users").where("email", "support-spec@raayti.test").delete();
        await dropOtherTenant();
    });

    test("401 without a session or with a shopper token", async ({ client }) => {
        (await client.get(`${BASE}/tickets`)).assertStatus(401);
        (await client.post(`${BASE}/tickets`).json({ body: BODY })).assertStatus(401);
        const { user } = await createShopper();
        (await client.get(`${BASE}/tickets`).loginAs(user)).assertStatus(401);
        (await client.get(`${BASE}/meta`).loginAs(user)).assertStatus(401);
    });

    test("a staff member opens a ticket: topic inferred, dues, participants, undo window", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff", displayName: "علی" });
        const res = await client
            .post(`${BASE}/tickets`)
            .loginAs(staff)
            .json({ body: BODY, context: { page: "/fa/test/payments", secret: "x" } });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const ticket = dataOf<Ticket>(res.body());
        assert.equal(ticket.status, "awaiting_support");
        assert.equal(ticket.category_key, "payments");
        assert.equal(ticket.priority, "high");
        assert.isString(ticket.can.cancel_until);
        assert.deepEqual(
            ticket.participants.map((p) => [p.user_id, p.role]),
            [[Number(staff.id), "requester"]],
        );
        assert.equal(ticket.participants[0]!.name, "علی");
        assert.equal(ticket.participants[0]!.member_role, "staff", "the people card shows the member's role");
        assert.isString(ticket.participants[0]!.contact);
        const row = await db.connection("postgres_admin").from("support_tickets").where("id", ticket.id).firstOrFail();
        assert.isNotNull(row.first_response_due_at);
        assert.notProperty(row.context, "secret");
        assert.equal(row.channel, "dashboard");
        const audit = await db.from("admin_audit_log").where("action", "support.ticket.create").count("* as total");
        assert.equal(Number(audit[0]!.total), 1);
    });

    test("priority is ours: a member may only flag the emergency, nothing else", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        for (const impact of ["feature_broken", "workaround", "question", "urgent"]) {
            const refused = await client.post(`${BASE}/tickets`).loginAs(staff).json({ body: BODY, impact });
            refused.assertStatus(422);
        }
        const question = await open(client, staff, { category_key: "feedback" });
        assert.equal(question.priority, "low");
        const res = await client.post(`${BASE}/tickets`).loginAs(staff).json({ body: BODY, impact: "shop_down" });
        res.assertStatus(201);
        res.assertAgainstApiSpec();
        const ticket = dataOf<Ticket>(res.body());
        assert.equal(ticket.priority, "urgent");
        const audit = await db
            .from("admin_audit_log")
            .where("action", "support.ticket.create")
            .where("entity_id", String(ticket.id))
            .firstOrFail();
        assert.isTrue((typeof audit.payload === "string" ? JSON.parse(audit.payload) : audit.payload).emergency);
    });

    test("the body is checked and unknown records are refused", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const short = await client.post(`${BASE}/tickets`).loginAs(staff).json({ body: "کمک" });
        short.assertStatus(422);
        assert.equal(codeOf(short.body()), "E_TICKET_BODY");
        const ref = await client
            .post(`${BASE}/tickets`)
            .loginAs(staff)
            .json({ body: BODY, linked_refs: [{ kind: "order", id: 999999 }] });
        ref.assertStatus(422);
        assert.equal(codeOf(ref.body()), "E_SUPPORT_REF");
    });

    test("the thread never carries internal notes, internal events or operator emails", async ({ client, assert }) => {
        const owner = await createMember({ role: "owner" });
        const ticket = await open(client, owner);
        await operatorMessage(ticket.id, { internal: true, body: "یادداشت داخلی محرمانه" });
        await operatorMessage(ticket.id, { body: "سلام، بررسی می‌کنیم." });
        await db
            .connection("postgres_admin")
            .table("support_ticket_events")
            .insert({
                tenant_id: TEST_TENANT_ID,
                ticket_id: ticket.id,
                kind: "assigned",
                actor_kind: "operator",
                actor_id: operatorId,
                payload: JSON.stringify({ note: "secret" }),
                internal: true,
            });

        const res = await client.get(`${BASE}/tickets/${ticket.id}`).loginAs(owner);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const raw = JSON.stringify(res.body());
        assert.notInclude(raw, "یادداشت داخلی محرمانه");
        assert.notInclude(raw, "support-spec@raayti.test");
        assert.notInclude(raw, "secret");
        const thread = dataOf<Ticket>(res.body());
        assert.lengthOf(thread.messages, 2);
        assert.deepEqual(thread.messages[1]!.agent, { name: "مریم احمدی", first_name: "مریم", avatar_url: null });
        assert.notInclude(
            thread.events.map((e) => e.kind),
            "assigned",
        );
    });

    test("staff see their own, CC'd and shared tickets; owners and admins see every ticket", async ({ client, assert }) => {
        const author = await createMember({ role: "staff" });
        const other = await createMember({ role: "staff" });
        const cc = await createMember({ role: "staff" });
        const admin = await createMember({ role: "admin" });
        const privateTicket = await open(client, author, { shared_with_shop: false });
        const ccTicket = await open(client, author, { shared_with_shop: false, cc_user_ids: [Number(cc.id)] });
        const shared = await open(client, author);

        const ids = async (member: User) =>
            dataOf<Ticket[]>((await client.get(`${BASE}/tickets`).loginAs(member)).body())
                .map((t) => t.id)
                .sort();
        assert.deepEqual(await ids(author), [privateTicket.id, ccTicket.id, shared.id].sort());
        assert.deepEqual(await ids(other), [shared.id]);
        assert.deepEqual(await ids(cc), [ccTicket.id, shared.id].sort());
        assert.deepEqual(await ids(admin), [privateTicket.id, ccTicket.id, shared.id].sort());
        (await client.get(`${BASE}/tickets/${privateTicket.id}`).loginAs(other)).assertStatus(404);
        (await client.post(`${BASE}/tickets/${privateTicket.id}/messages`).loginAs(other).json({ body: "سلام" })).assertStatus(
            404,
        );
    });

    test("another shop's member never reaches this shop's tickets", async ({ client, assert }) => {
        const owner = await createMember({ role: "owner" });
        const ticket = await open(client, owner);
        const foreign = await createMember({ role: "owner", tenantId: OTHER_TENANT_ID });
        const list = await client.get(`${BASE}/tickets`).header("X-Raayti-Tenant", OTHER_TENANT_SLUG).loginAs(foreign);
        list.assertStatus(200);
        assert.lengthOf(dataOf<Ticket[]>(list.body()), 0);
        (
            await client.get(`${BASE}/tickets/${ticket.id}`).header("X-Raayti-Tenant", OTHER_TENANT_SLUG).loginAs(foreign)
        ).assertStatus(404);
        (
            await client
                .post(`${BASE}/tickets/${ticket.id}/messages`)
                .header("X-Raayti-Tenant", OTHER_TENANT_SLUG)
                .loginAs(foreign)
                .json({ body: "سلام از فروشگاه دیگر" })
        ).assertStatus(404);
        (await client.get(`${BASE}/tickets`).header("X-Raayti-Tenant", "test").loginAs(foreign)).assertStatus(404);
    });

    test("tabs, search, number lookup and counts", async ({ client, assert }) => {
        const owner = await createMember({ role: "owner" });
        const a = await open(client, owner, { subject: "مشکل دامنه اختصاصی" });
        const b = await open(client, owner, { subject: "سوال درباره صورت‌حساب" });
        await setStatus(b.id, "awaiting_customer");
        const c = await open(client, owner);
        await setStatus(c.id, "solved");

        const tab = async (name: string) =>
            dataOf<Ticket[]>((await client.get(`${BASE}/tickets?tab=${name}`).loginAs(owner)).body()).map((t) => t.id);
        assert.sameMembers(await tab("open"), [a.id, b.id]);
        assert.deepEqual(await tab("awaiting_you"), [b.id]);
        assert.deepEqual(await tab("solved"), [c.id]);

        const search = await client.get(`${BASE}/tickets?q=${encodeURIComponent("دامنه")}`).loginAs(owner);
        search.assertStatus(200);
        search.assertAgainstApiSpec();
        assert.deepEqual(
            dataOf<Ticket[]>(search.body()).map((t) => t.id),
            [a.id],
        );
        const byNumber = await client.get(`${BASE}/tickets?q=${encodeURIComponent(`#${b.number}`)}`).loginAs(owner);
        assert.deepEqual(
            dataOf<Ticket[]>(byNumber.body()).map((t) => t.id),
            [b.id],
        );

        const counts = await client.get(`${BASE}/tickets/counts`).loginAs(owner);
        counts.assertStatus(200);
        counts.assertAgainstApiSpec();
        assert.deepEqual(dataOf(counts.body()), { open: 2, awaiting_you: 1, solved: 1, all: 3, unread: 0 });
        (await client.get(`${BASE}/tickets?bogus=1`).loginAs(owner)).assertStatus(422);
    });

    test("an operator reply is unread until read; receipts follow the read position", async ({ client, assert }) => {
        const owner = await createMember({ role: "owner" });
        const ticket = await open(client, owner);
        const reply = await operatorMessage(ticket.id);
        const list = dataOf<Ticket[]>((await client.get(`${BASE}/tickets`).loginAs(owner)).body());
        assert.isTrue(list[0]!.unread);
        assert.equal(dataOf<{ unread: number }>((await client.get(`${BASE}/tickets/counts`).loginAs(owner)).body()).unread, 1);

        const read = await client.post(`${BASE}/tickets/${ticket.id}/read`).loginAs(owner).json({});
        read.assertStatus(200);
        read.assertAgainstApiSpec();
        assert.equal(dataOf<{ last_read_message_id: number }>(read.body()).last_read_message_id, reply);
        const after = dataOf<Ticket>((await client.get(`${BASE}/tickets/${ticket.id}`).loginAs(owner)).body());
        assert.isFalse(after.unread);
        assert.deepEqual(
            after.messages.find((m) => m.id === reply)!.seen_by.map((p) => p.user_id),
            [Number(owner.id)],
        );

        const viewer = await createMember({ role: "staff" });
        const shared = await client.post(`${BASE}/tickets/${ticket.id}/read`).loginAs(viewer).json({});
        assert.isNull(dataOf<{ last_read_message_id: number | null }>(shared.body()).last_read_message_id);
    });

    test("reply: a member's reply reopens a solved ticket, a closed one refuses, a follow-up links back", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ role: "owner" });
        const ticket = await open(client, owner);
        const reply = await client
            .post(`${BASE}/tickets/${ticket.id}/messages`)
            .loginAs(owner)
            .json({ body: "اطلاعات بیشتر: کد خطا ۵۰۲" });
        reply.assertStatus(201);
        reply.assertAgainstApiSpec();
        assert.lengthOf(dataOf<Ticket>(reply.body()).messages, 2);

        await setStatus(ticket.id, "solved");
        const reopened = dataOf<Ticket>(
            (await client.post(`${BASE}/tickets/${ticket.id}/messages`).loginAs(owner).json({ body: "دوباره خطا داد" })).body(),
        );
        assert.equal(reopened.status, "awaiting_support");
        assert.equal(reopened.reopened_count, 1);
        assert.include(
            reopened.events.map((e) => e.kind),
            "reopened",
        );

        await setStatus(ticket.id, "closed");
        const closed = await client.post(`${BASE}/tickets/${ticket.id}/messages`).loginAs(owner).json({ body: "هنوز مشکل هست" });
        closed.assertStatus(409);
        assert.equal(codeOf(closed.body()), "E_TICKET_CLOSED");

        const followup = await client.post(`${BASE}/tickets/${ticket.id}/followup`).loginAs(owner).json({ body: BODY });
        followup.assertStatus(201);
        followup.assertAgainstApiSpec();
        const next = dataOf<Ticket>(followup.body());
        assert.deepEqual(next.followup_of, { id: ticket.id, number: ticket.number });
        assert.equal(next.category_key, ticket.category_key);
    });

    test("a member who writes on a shared ticket becomes a CC", async ({ client, assert }) => {
        const author = await createMember({ role: "staff" });
        const colleague = await createMember({ role: "staff" });
        const ticket = await open(client, author);
        await client.post(`${BASE}/tickets/${ticket.id}/messages`).loginAs(colleague).json({ body: "من هم همین خطا را دیدم" });
        const thread = dataOf<Ticket>((await client.get(`${BASE}/tickets/${ticket.id}`).loginAs(author)).body());
        assert.deepEqual(
            thread.participants.map((p) => [p.user_id, p.role]),
            [
                [Number(author.id), "requester"],
                [Number(colleague.id), "cc"],
            ],
        );
    });

    test("solve, rate (same rating is a no-op), and rating an open ticket is refused", async ({ client, assert }) => {
        const owner = await createMember({ role: "owner" });
        const ticket = await open(client, owner);
        const early = await client.put(`${BASE}/tickets/${ticket.id}/csat`).loginAs(owner).json({ score: "great" });
        early.assertStatus(409);
        assert.equal(codeOf(early.body()), "E_TICKET_CSAT");

        const solved = await client.post(`${BASE}/tickets/${ticket.id}/solve`).loginAs(owner);
        solved.assertStatus(200);
        solved.assertAgainstApiSpec();
        assert.equal(dataOf<Ticket>(solved.body()).status, "solved");

        const rate = await client
            .put(`${BASE}/tickets/${ticket.id}/csat`)
            .loginAs(owner)
            .json({ score: "unhappy", comment: "دیر جواب دادید" });
        rate.assertStatus(200);
        rate.assertAgainstApiSpec();
        assert.deepEqual((rate.body() as { meta: unknown }).meta, { changed: true, offer_reopen: true });
        const again = await client
            .put(`${BASE}/tickets/${ticket.id}/csat`)
            .loginAs(owner)
            .json({ score: "unhappy", comment: "دیر جواب دادید" });
        assert.deepEqual((again.body() as { meta: unknown }).meta, { changed: false, offer_reopen: true });
        const events = await db
            .connection("postgres_admin")
            .from("support_ticket_events")
            .where("ticket_id", ticket.id)
            .where("kind", "csat");
        assert.lengthOf(events, 1);
    });

    test("escalate raises the priority once", async ({ client, assert }) => {
        const owner = await createMember({ role: "owner" });
        const ticket = await open(client, owner, { category_key: "storefront" });
        const first = await client
            .post(`${BASE}/tickets/${ticket.id}/escalate`)
            .loginAs(owner)
            .json({ reason: "فروش ما متوقف شده" });
        first.assertStatus(200);
        first.assertAgainstApiSpec();
        const escalated = dataOf<Ticket>(first.body());
        assert.isTrue(escalated.escalated);
        assert.equal(escalated.priority, "high");
        const second = dataOf<Ticket>(
            (await client.post(`${BASE}/tickets/${ticket.id}/escalate`).loginAs(owner).json({})).body(),
        );
        assert.equal(second.priority, "high");
    });

    test("sharing, CC and access: requester-only changes, same value writes nothing", async ({ client, assert }) => {
        const author = await createMember({ role: "staff" });
        const colleague = await createMember({ role: "staff" });
        const admin = await createMember({ role: "admin" });
        const ticket = await open(client, author);

        const refused = await client.patch(`${BASE}/tickets/${ticket.id}`).loginAs(colleague).json({ shared_with_shop: false });
        refused.assertStatus(403);
        assert.equal(codeOf(refused.body()), "E_SUPPORT_NOT_REQUESTER");

        const share = await client
            .patch(`${BASE}/tickets/${ticket.id}`)
            .loginAs(author)
            .json({ shared_with_shop: false, cc_user_ids: [Number(colleague.id)], access_grant: true });
        share.assertStatus(200);
        share.assertAgainstApiSpec();
        const updated = dataOf<Ticket>(share.body());
        assert.isFalse(updated.shared_with_shop);
        assert.isString(updated.access_granted_until);
        assert.isTrue((share.body() as { meta: { changed: boolean } }).meta.changed);

        const same = await client
            .patch(`${BASE}/tickets/${ticket.id}`)
            .loginAs(author)
            .json({ shared_with_shop: false, cc_user_ids: [Number(colleague.id)], access_grant: true });
        assert.isFalse((same.body() as { meta: { changed: boolean } }).meta.changed);
        const audits = await db.from("admin_audit_log").where("action", "support.ticket.update").count("* as total");
        assert.equal(Number(audits[0]!.total), 1);

        const grant = await client.patch(`${BASE}/tickets/${ticket.id}`).loginAs(admin).json({ access_grant: false });
        grant.assertStatus(200);
        assert.isNull(dataOf<Ticket>(grant.body()).access_granted_until);
        const notGrantor = await client.patch(`${BASE}/tickets/${ticket.id}`).loginAs(admin).json({ access_grant: true });
        notGrantor.assertStatus(403);

        const foreign = await createMember({ role: "staff", tenantId: OTHER_TENANT_ID });
        const badCc = await client
            .patch(`${BASE}/tickets/${ticket.id}`)
            .loginAs(author)
            .json({ cc_user_ids: [Number(foreign.id)] });
        badCc.assertStatus(422);
        assert.equal(codeOf(badCc.body()), "E_SUPPORT_CC");
    });

    test("cancel works only inside the undo window", async ({ client, assert }) => {
        const owner = await createMember({ role: "owner" });
        const ticket = await open(client, owner);
        (await client.delete(`${BASE}/tickets/${ticket.id}/pending`).loginAs(owner)).assertStatus(204);
        assert.isNull(await db.connection("postgres_admin").from("support_tickets").where("id", ticket.id).first());

        const late = await open(client, owner);
        await db
            .connection("postgres_admin")
            .from("support_tickets")
            .where("id", late.id)
            .update({ notify_operators_at: DateTime.utc().minus({ seconds: 1 }).toSQL() });
        const refused = await client.delete(`${BASE}/tickets/${late.id}/pending`).loginAs(owner);
        refused.assertStatus(409);
        assert.equal(codeOf(refused.body()), "E_TICKET_UNDO_EXPIRED");
    });

    test("ten tickets a day per member, then 429", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const now = DateTime.utc().toSQL()!;
        await db
            .connection("postgres_admin")
            .table("support_tickets")
            .multiInsert(
                Array.from({ length: 10 }, (_, i) => ({
                    tenant_id: TEST_TENANT_ID,
                    requester_user_id: Number(staff.id),
                    subject: `تیکت ${i}`,
                    category_key: "other",
                    status: "new",
                    search_text: `t${i}`,
                    created_at: now,
                    updated_at: now,
                })),
            );
        const res = await client.post(`${BASE}/tickets`).loginAs(staff).json({ body: BODY });
        res.assertStatus(429);
        assert.equal(codeOf(res.body()), "E_TICKET_LIMIT");
    });

    test("a console impersonation reads but never writes as the member", async ({ client, assert }) => {
        const owner = await createMember({ role: "owner" });
        const token = await staffBearer(owner, impersonationAbilities(operatorId, TEST_TENANT_ID));
        (await client.get(`${BASE}/tickets`).bearerToken(token)).assertStatus(200);
        const res = await client.post(`${BASE}/tickets`).bearerToken(token).json({ body: BODY });
        res.assertStatus(403);
        assert.equal(codeOf(res.body()), "E_SUPPORT_IMPERSONATED");
    });

    test("typing is a heartbeat", async ({ client }) => {
        const owner = await createMember({ role: "owner" });
        const ticket = await open(client, owner);
        (await client.post(`${BASE}/tickets/${ticket.id}/typing`).loginAs(owner)).assertStatus(204);
    });
});

test.group("Admin support start flow", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
    });

    test("meta: topics, impacts with expected reply, hours, incidents, limits", async ({ client, assert }) => {
        const staff = await createMember({ role: "staff" });
        const res = await client.get(`${BASE}/meta`).loginAs(staff);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const meta = dataOf<{
            topics: Array<{ key: string }>;
            impacts: Array<{ impact: string; expected_first_reply_at: string | null }>;
            view_all: boolean;
        }>(res.body());
        assert.include(
            meta.topics.map((t) => t.key),
            "payments",
        );
        assert.lengthOf(meta.impacts, 4);
        assert.isString(meta.impacts[0]!.expected_first_reply_at);
        assert.isFalse(meta.view_all);
    });

    test("suggest infers the topic, ranks snippets and finds duplicates; deflection and incident follow", async ({
        client,
        assert,
    }) => {
        const owner = await createMember({ role: "owner" });
        await open(client, owner);
        const [incident] = (await db
            .connection("postgres_admin")
            .table("support_incidents")
            .insert({ title: "اختلال درگاه‌ها", body: "در حال بررسی", status: "investigating", affected_categories: ["payments"] })
            .returning("id")) as Array<{ id: number }>;

        const res = await client
            .get(`${BASE}/suggest?q=${encodeURIComponent("درگاه پرداخت خطا")}&route=/fa/test/payments`)
            .loginAs(owner);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = dataOf<{
            inferred_category: string;
            incidents: Array<{ id: number; subscribed: boolean }>;
            duplicates: Array<{ id: number }>;
        }>(res.body());
        assert.equal(data.inferred_category, "payments");
        assert.deepEqual(
            data.incidents.map((i) => i.id),
            [Number(incident!.id)],
        );
        assert.lengthOf(data.duplicates, 1);

        const sub = await client.post(`${BASE}/incidents/${incident!.id}/subscribe`).loginAs(owner);
        sub.assertStatus(200);
        sub.assertAgainstApiSpec();
        await client.post(`${BASE}/incidents/${incident!.id}/subscribe`).loginAs(owner);
        const follows = await db
            .connection("postgres_admin")
            .from("support_incident_subscriptions")
            .where("incident_id", incident!.id);
        assert.lengthOf(follows, 1);
        const unsub = await client.delete(`${BASE}/incidents/${incident!.id}/subscribe`).loginAs(owner);
        unsub.assertStatus(200);
        unsub.assertAgainstApiSpec();
        (await client.delete(`${BASE}/incidents/${incident!.id}/subscribe`).loginAs(owner)).assertStatus(200);
        const after = await db
            .connection("postgres_admin")
            .from("support_incident_subscriptions")
            .where("incident_id", incident!.id);
        assert.lengthOf(after, 0);
        await client.post(`${BASE}/incidents/${incident!.id}/subscribe`).loginAs(owner);
        (await client.post(`${BASE}/incidents/999999/subscribe`).loginAs(owner)).assertStatus(404);

        const deflect = await client
            .post(`${BASE}/deflections`)
            .loginAs(owner)
            .json({ incident_id: Number(incident!.id), query: "درگاه" });
        deflect.assertStatus(201);
        deflect.assertAgainstApiSpec();
        await db.connection("postgres_admin").from("support_incidents").where("id", incident!.id).delete();
    });
});
