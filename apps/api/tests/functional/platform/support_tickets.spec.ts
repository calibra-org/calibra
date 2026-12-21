import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import PlatformUser from "#models/platform_user";
import type User from "#models/user";
import { createMember } from "#tests/helpers/members";
import { dropOtherTenant, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/other_tenant";
import { operatorToken } from "#tests/helpers/platform";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Raayti Support, the console inbox and ticket page (`docs/support.md` §3): auth, views and counts,
 * filters and the SLA-first order, `#number` search, the detail with internal notes (never shown to
 * the shop), mentions and the badge, header PATCH with `version` (409 and the same-value no-op), the
 * stale-send guard, send-with-status, presence, merge, bulk, take-next, away, the shop sidebar and the
 * overview's Support line.
 */

const BASE = "/api/v1/platform/support";
const SHOP = "/api/v1/admin/support";
const BODY = "درگاه پرداخت از دیروز خطا می‌دهد و مشتری‌ها نمی‌توانند پرداخت کنند.";
const STAFF_EMAIL = "support-console-staff@raayti.test";

const dataOf = <T = any>(body: unknown) => (body as { data: T }).data;
const codeOf = (body: unknown) => (body as { errors: Array<{ code: string }> }).errors[0]?.code;
const admin = () => db.connection("postgres_admin");

let owner = "";
let staff = "";
let staffId = 0;
let ownerId = 0;

async function staffToken(client: ApiClient): Promise<string> {
    await PlatformUser.firstOrCreate(
        { email: STAFF_EMAIL },
        { email: STAFF_EMAIL, passwordHash: "Passw0rd1!", name: "سارا رضایی", role: "staff" },
    );
    const login = await client.post("/api/v1/platform/auth/login").json({ email: STAFF_EMAIL, password: "Passw0rd1!" });
    return login.body().data.token.value as string;
}

async function open(
    client: ApiClient,
    member: User,
    body: Record<string, unknown> = {},
): Promise<{ id: number; number: number }> {
    const res = await client
        .post(`${SHOP}/tickets`)
        .loginAs(member)
        .json({ body: BODY, ...body });
    res.assertStatus(201);
    return dataOf(res.body());
}

const as = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Signs in the console owner and a staff operator for this test. */
async function login(client: ApiClient): Promise<void> {
    owner = await operatorToken(client);
    staff = await staffToken(client);
    ownerId = Number((await admin().from("platform_users").where("email", "ops@raayti.dev").firstOrFail()).id);
    staffId = Number((await admin().from("platform_users").where("email", STAFF_EMAIL).firstOrFail()).id);
}

test.group("Platform support tickets", (group) => {
    group.each.setup(async () => {
        await ensureOtherTenant();
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        await ensureOtherTenant();
    });
    group.teardown(async () => {
        await admin().from("platform_users").where("email", STAFF_EMAIL).delete();
        await dropOtherTenant();
    });

    test("401 without a console token; a shop token is not a console token", async ({ client }) => {
        await login(client);
        (await client.get(`${BASE}/tickets`)).assertStatus(401);
        (await client.get(`${BASE}/tickets/counts`)).assertStatus(401);
        const member = await createMember({ role: "owner" });
        (await client.get(`${BASE}/tickets`).loginAs(member)).assertStatus(401);
    });

    test("the inbox: views, counts, #number search, shop and status filters", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner", displayName: "نرگس" });
        const a = await open(client, member);
        const b = await open(client, member, { body: "دامنهٔ فروشگاه باز نمی‌شود و گواهی SSL خطا دارد. لطفاً بررسی کنید." });

        const list = await client.get(`${BASE}/tickets`).headers(as(owner));
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const rows = dataOf<
            Array<{ id: number; shop: { id: number }; requester: { name: string; avatar_url: string | null } | null }>
        >(list.body());
        assert.sameMembers(
            rows.map((r) => r.id),
            [a.id, b.id],
        );
        assert.equal(rows[0]!.shop.id, TEST_TENANT_ID);
        assert.equal(rows.find((r) => r.id === a.id)!.requester?.name, "نرگس");
        assert.isNull(rows.find((r) => r.id === a.id)!.requester?.avatar_url);

        const byNumber = await client
            .get(`${BASE}/tickets`)
            .headers(as(owner))
            .qs({ q: `#${b.number}` });
        assert.deepEqual(
            dataOf<Array<{ id: number }>>(byNumber.body()).map((r) => r.id),
            [b.id],
        );
        const otherShop = await client.get(`${BASE}/tickets`).headers(as(owner)).qs({ shop: OTHER_TENANT_ID });
        assert.lengthOf(dataOf<unknown[]>(otherShop.body()), 0);
        const solved = await client.get(`${BASE}/tickets`).headers(as(owner)).qs({ status: "solved,closed" });
        assert.lengthOf(dataOf<unknown[]>(solved.body()), 0);

        const unassigned = await client.get(`${BASE}/tickets`).headers(as(owner)).qs({ view: "unassigned" });
        assert.lengthOf(dataOf<unknown[]>(unassigned.body()), 2);
        const mine = await client.get(`${BASE}/tickets`).headers(as(owner)).qs({ view: "mine" });
        assert.lengthOf(dataOf<unknown[]>(mine.body()), 0);

        const counts = await client.get(`${BASE}/tickets/counts`).headers(as(owner));
        counts.assertStatus(200);
        counts.assertAgainstApiSpec();
        const views = dataOf<{ views: Record<string, number> }>(counts.body()).views;
        assert.equal(views.unassigned, 2);
        assert.equal(views.all, 2);
        assert.equal(views.mine, 0);
    });

    test("«اضطراری از طرف فروشگاه»: the emergency filter lists only shop-flagged emergencies", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        await open(client, member);
        const flagged = await open(client, member, { impact: "shop_down" });
        const list = await client.get(`${BASE}/tickets`).headers(as(owner)).qs({ emergency: true });
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const rows = dataOf<Array<{ id: number; impact: string | null; priority: string }>>(list.body());
        assert.deepEqual(
            rows.map((r) => [r.id, r.impact, r.priority]),
            [[flagged.id, "shop_down", "urgent"]],
        );
    });

    test("the SLA-first order puts the nearest due first", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const later = await open(client, member);
        const sooner = await open(client, member);
        await admin()
            .from("support_tickets")
            .where("id", later.id)
            .update({ first_response_due_at: new Date(Date.now() + 5 * 3_600_000) });
        await admin()
            .from("support_tickets")
            .where("id", sooner.id)
            .update({ first_response_due_at: new Date(Date.now() + 600_000) });
        const list = await client.get(`${BASE}/tickets`).headers(as(owner));
        assert.deepEqual(
            dataOf<Array<{ id: number }>>(list.body()).map((r) => r.id),
            [sooner.id, later.id],
        );
    });

    test("an internal note with a mention: the badge, the shop never sees it", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const ticket = await open(client, member);
        const note = await client
            .post(`${BASE}/tickets/${ticket.id}/messages`)
            .headers(as(owner))
            .json({ body: "@سارا لطفاً لاگ درگاه را ببین.", visibility: "internal", mentions: [staffId] });
        note.assertStatus(201);
        note.assertAgainstApiSpec();
        const detail = dataOf<{ status: string; messages: Array<{ visibility: string; mentions: number[] }> }>(note.body());
        assert.equal(detail.status, "open");
        assert.deepEqual(detail.messages.at(-1)!.mentions, [staffId]);

        const badge = await client.get(`${BASE}/tickets/counts`).headers(as(staff));
        assert.equal(dataOf<{ badge: { mentions: number } }>(badge.body()).badge.mentions, 1);
        const seen = await client.post(`${BASE}/seen`).headers(as(staff)).json({ mentions: true });
        seen.assertStatus(200);
        seen.assertAgainstApiSpec();
        assert.equal(dataOf<{ mentions: number }>(seen.body()).mentions, 0);

        const mentionsView = await client.get(`${BASE}/tickets`).headers(as(staff)).qs({ view: "mentions" });
        assert.lengthOf(dataOf<unknown[]>(mentionsView.body()), 1);

        const shopView = await client.get(`${SHOP}/tickets/${ticket.id}`).loginAs(member);
        const messages = dataOf<{ messages: Array<{ body: string }> }>(shopView.body()).messages;
        assert.isFalse(messages.some((m) => m.body.includes("لاگ درگاه")));

        const bad = await client
            .post(`${BASE}/tickets/${ticket.id}/messages`)
            .headers(as(owner))
            .json({ body: "یادداشت", visibility: "internal", mentions: [999_999] });
        bad.assertStatus(422);
        assert.equal(codeOf(bad.body()), "E_SUPPORT_MENTION");
    });

    test("a public reply: stale guard, send-with-status, assigns the sender", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const ticket = await open(client, member);
        const first = await client.get(`${BASE}/tickets/${ticket.id}`).headers(as(owner));
        first.assertAgainstApiSpec();
        const seenId = dataOf<{ latest_public_message_id: number }>(first.body()).latest_public_message_id;

        (
            await client
                .post(`${SHOP}/tickets/${ticket.id}/messages`)
                .loginAs(member)
                .json({ body: "یک نکتهٔ دیگر هم اضافه کنم." })
        ).assertStatus(201);
        const stale = await client
            .post(`${BASE}/tickets/${ticket.id}/messages`)
            .headers(as(owner))
            .json({ body: "سلام، بررسی شد.", visibility: "public", last_seen_message_id: seenId });
        stale.assertStatus(409);
        assert.equal(codeOf(stale.body()), "E_TICKET_STALE");

        const latest = dataOf<{ latest_public_message_id: number }>(
            (await client.get(`${BASE}/tickets/${ticket.id}`).headers(as(owner))).body(),
        ).latest_public_message_id;
        const sent = await client
            .post(`${BASE}/tickets/${ticket.id}/messages`)
            .headers(as(owner))
            .json({ body: "سلام، بررسی شد.", visibility: "public", last_seen_message_id: latest, then_status: "on_hold" });
        sent.assertStatus(201);
        const detail = dataOf<{
            status: string;
            assignee: { id: number; avatar_url: string | null } | null;
            first_responded_at: string | null;
        }>(sent.body());
        assert.equal(detail.status, "on_hold");
        assert.equal(detail.assignee?.id, ownerId);
        assert.isNull(detail.assignee?.avatar_url);
        assert.isString(detail.first_responded_at);

        const shopView = await client.get(`${SHOP}/tickets/${ticket.id}`).loginAs(member);
        const messages = dataOf<{ messages: Array<{ author_kind: string; body: string }> }>(shopView.body()).messages;
        assert.equal(messages.at(-1)!.body, "سلام، بررسی شد.");
    });

    test("PATCH: version conflict, same-value no-op, priority re-plans the dues", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const ticket = await open(client, member);
        const before = dataOf<{ version: number; priority: string; first_response_due_at: string }>(
            (await client.get(`${BASE}/tickets/${ticket.id}`).headers(as(owner))).body(),
        );

        const same = await client
            .patch(`${BASE}/tickets/${ticket.id}`)
            .headers(as(owner))
            .json({ version: 999, priority: before.priority });
        same.assertStatus(200);
        same.assertAgainstApiSpec();
        assert.isFalse(same.body().changed);

        const stale = await client
            .patch(`${BASE}/tickets/${ticket.id}`)
            .headers(as(owner))
            .json({ version: before.version + 5, priority: "urgent" });
        stale.assertStatus(409);
        assert.equal(codeOf(stale.body()), "E_TICKET_VERSION");

        const changed = await client
            .patch(`${BASE}/tickets/${ticket.id}`)
            .headers(as(owner))
            .json({ version: before.version, priority: "urgent", tags: ["Gateway", "gateway"], assignee_id: staffId });
        changed.assertStatus(200);
        const after = dataOf<{
            version: number;
            priority: string;
            tags: string[];
            assignee: { id: number };
            first_response_due_at: string;
        }>(changed.body());
        assert.isTrue(changed.body().changed);
        assert.equal(after.version, before.version + 1);
        assert.equal(after.priority, "urgent");
        assert.deepEqual(after.tags, ["gateway"]);
        assert.equal(after.assignee.id, staffId);
        assert.isBelow(Date.parse(after.first_response_due_at), Date.parse(before.first_response_due_at));

        const audit = await admin().from("platform_audit_log").where("action", "support.ticket.update").count("* as n").first();
        assert.equal(Number(audit?.n), 1);

        const unknown = await client.patch(`${BASE}/tickets/${ticket.id}`).headers(as(owner)).json({ team_key: "no_such_team" });
        unknown.assertStatus(422);
        assert.equal(codeOf(unknown.body()), "E_SUPPORT_TEAM");
        (await client.patch(`${BASE}/tickets/99999999`).headers(as(owner)).json({ priority: "low" })).assertStatus(404);
    });

    test("presence: a heartbeat answers who is on the ticket; the inbox shows the dot", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const ticket = await open(client, member);
        (await client.post(`${BASE}/tickets/${ticket.id}/presence`).headers(as(staff)).json({ state: "viewing" })).assertStatus(
            200,
        );
        const res = await client.post(`${BASE}/tickets/${ticket.id}/presence`).headers(as(owner)).json({ state: "typing" });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const presence = dataOf<Array<{ platform_user_id: number; state: string }>>(res.body());
        assert.sameMembers(
            presence.map((p) => p.platform_user_id),
            [ownerId, staffId],
        );
        const list = await client.get(`${BASE}/tickets`).headers(as(owner));
        assert.lengthOf(dataOf<Array<{ presence: unknown[] }>>(list.body())[0]!.presence, 2);
    });

    test("merge: the source closes into the target, its messages show inline, other shops refused", async ({
        client,
        assert,
    }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const cc = await createMember({ role: "staff" });
        const source = await open(client, cc);
        const target = await open(client, member);
        const res = await client.post(`${BASE}/tickets/${source.id}/merge`).headers(as(owner)).json({ target_id: target.id });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const detail = dataOf<{
            id: number;
            merged_from: Array<{ id: number }>;
            messages: Array<{ merged_from_number: number | null }>;
            participants: Array<{ user_id: number; participant_role: string }>;
        }>(res.body());
        assert.equal(detail.id, target.id);
        assert.deepEqual(
            detail.merged_from.map((l) => l.id),
            [source.id],
        );
        assert.isTrue(detail.messages.some((m) => m.merged_from_number === source.number));
        assert.isTrue(detail.participants.some((p) => p.user_id === Number(cc.id) && p.participant_role === "cc"));
        const row = await admin().from("support_tickets").where("id", source.id).firstOrFail();
        assert.equal(row.status, "closed");
        assert.equal(Number(row.merged_into_id), target.id);

        const again = await client.post(`${BASE}/tickets/${source.id}/merge`).headers(as(owner)).json({ target_id: target.id });
        again.assertStatus(422);
        const self = await client.post(`${BASE}/tickets/${target.id}/merge`).headers(as(owner)).json({ target_id: target.id });
        self.assertStatus(422);
    });

    test("bulk: one action over many tickets, unknown ids reported", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const a = await open(client, member);
        const b = await open(client, member);
        const res = await client
            .post(`${BASE}/tickets/bulk`)
            .headers(as(owner))
            .json({ ids: [a.id, b.id, 99_999_999], action: "assign", assignee_id: staffId });
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const result = dataOf<{ changed: number[]; unchanged: number[]; failed: Array<{ id: number }> }>(res.body());
        assert.sameMembers(result.changed, [a.id, b.id]);
        assert.deepEqual(
            result.failed.map((f) => f.id),
            [99_999_999],
        );
        const again = await client
            .post(`${BASE}/tickets/bulk`)
            .headers(as(owner))
            .json({ ids: [a.id], action: "assign", assignee_id: staffId });
        assert.deepEqual(dataOf<{ unchanged: number[] }>(again.body()).unchanged, [a.id]);
        const tags = await client
            .post(`${BASE}/tickets/bulk`)
            .headers(as(owner))
            .json({ ids: [a.id, b.id], action: "tags", add_tags: ["outage"] });
        assert.sameMembers(dataOf<{ changed: number[] }>(tags.body()).changed, [a.id, b.id]);
        const missing = await client
            .post(`${BASE}/tickets/bulk`)
            .headers(as(owner))
            .json({ ids: [a.id], action: "status" });
        missing.assertStatus(422);
    });

    test("take-next assigns the most urgent unassigned ticket; away returns tickets to the queue", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const low = await open(client, member);
        const urgent = await open(client, member);
        await admin()
            .from("support_tickets")
            .where("id", urgent.id)
            .update({ first_response_due_at: new Date(Date.now() + 60_000) });
        const res = await client.post(`${BASE}/take-next`).headers(as(staff)).json({});
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.equal(dataOf<{ id: number }>(res.body()).id, urgent.id);
        const second = await client.post(`${BASE}/take-next`).headers(as(staff)).json({});
        assert.equal(dataOf<{ id: number }>(second.body()).id, low.id);
        const none = await client.post(`${BASE}/take-next`).headers(as(staff)).json({});
        assert.isNull(dataOf(none.body()));

        const away = await client.post(`${BASE}/availability`).headers(as(staff)).json({ away: true });
        away.assertStatus(200);
        away.assertAgainstApiSpec();
        assert.deepEqual(dataOf(away.body()), { away: true, released: 2 });
        const row = await admin().from("support_tickets").where("id", urgent.id).firstOrFail();
        assert.isNull(row.assignee_platform_user_id);
        assert.equal(Number(row.last_assignee_platform_user_id), staffId);

        const operators = await client.get(`${BASE}/operators`).headers(as(owner));
        operators.assertStatus(200);
        operators.assertAgainstApiSpec();
        assert.isTrue(dataOf<Array<{ id: number; away: boolean }>>(operators.body()).find((o) => o.id === staffId)!.away);
    });

    test("the shop sidebar: plan, members, previous tickets, impersonation only while access is granted", async ({
        client,
        assert,
    }) => {
        await login(client);
        const member = await createMember({ role: "owner", displayName: "رضا" });
        const older = await open(client, member);
        const ticket = await open(client, member);
        const res = await client.get(`${BASE}/tickets/${ticket.id}/context`).headers(as(owner));
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const context = dataOf<{
            shop: { id: number };
            members: Array<{ user_id: number; is_requester: boolean }>;
            previous_tickets: Array<{ id: number }>;
            actions: { impersonate: { allowed: boolean; reason: string | null } };
        }>(res.body());
        assert.equal(context.shop.id, TEST_TENANT_ID);
        assert.isTrue(context.members.some((m) => m.user_id === Number(member.id) && m.is_requester));
        assert.deepEqual(
            context.previous_tickets.map((t) => t.id),
            [older.id],
        );
        assert.deepEqual(context.actions.impersonate, { ...context.actions.impersonate, allowed: false, reason: "no_grant" });

        await admin()
            .from("support_tickets")
            .where("id", ticket.id)
            .update({ access_granted_until: new Date(Date.now() + 3_600_000) });
        const granted = await client.get(`${BASE}/tickets/${ticket.id}/context`).headers(as(owner));
        assert.isTrue(dataOf<{ actions: { impersonate: { allowed: boolean } } }>(granted.body()).actions.impersonate.allowed);
    });

    test("the overview's attention list carries the Support line", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const ticket = await open(client, member);
        await admin()
            .from("support_tickets")
            .where("id", ticket.id)
            .update({ priority: "urgent", first_response_due_at: new Date(Date.now() - 60_000) });
        const res = await client.get("/api/v1/platform/overview/attention").headers(as(owner));
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(dataOf<{ support: unknown }>(res.body()).support, { breached: 1, urgent: 1, unassigned: 1 });
    });
});
