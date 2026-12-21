import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import type User from "#models/user";
import { impersonationAbilities } from "#services/auth/impersonation";
import { setOperatorNotifierFetch } from "#services/platform/operator_notifier";
import { ticketTokenSeconds } from "#services/support/ticket_impersonation";
import { createMember, staffBearer } from "#tests/helpers/members";
import { operatorToken } from "#tests/helpers/platform";
import { TEST_TENANT_ID, TEST_TENANT_SLUG } from "#tests/helpers/tenant";

/**
 * The console's reach into a shop through Support (`docs/support.md` §2 step 9, §3, §5): signing in as
 * the requester only under a live temporary-access grant (token capped at the grant, deleted on
 * revoke); an impersonated read never moves the member's read position; an internal note's typing is
 * never shown to the shop; the shop sees merged tickets' messages inline; merging into a missing
 * ticket is a 404; a reopened ticket never lands on an operator who is away.
 */

const SHOP = "/api/v1/admin/support";
const CONSOLE = "/api/v1/platform/support";
const BODY = "درگاه پرداخت از دیروز خطا می‌دهد و مشتری‌ها نمی‌توانند پرداخت کنند.";
const admin = () => db.connection("postgres_admin");

let ops = "";
let opsId = 0;

async function login(client: ApiClient): Promise<void> {
    ops = await operatorToken(client);
    opsId = Number((await admin().from("platform_users").where("email", "ops@raayti.dev").firstOrFail()).id);
}

async function open(client: ApiClient, member: User, extra: Record<string, unknown> = {}): Promise<number> {
    const res = await client
        .post(`${SHOP}/tickets`)
        .loginAs(member)
        .json({ body: BODY, ...extra });
    res.assertStatus(201);
    return Number(res.body().data.id);
}

async function reply(client: ApiClient, id: number, extra: Record<string, unknown> = {}): Promise<number> {
    const detail = await client.get(`${CONSOLE}/tickets/${id}`).bearerToken(ops);
    const latest = Number(detail.body().data.latest_public_message_id);
    const res = await client
        .post(`${CONSOLE}/tickets/${id}/messages`)
        .bearerToken(ops)
        .json({ body: "سلام، بررسی شد.", visibility: "public", last_seen_message_id: latest, ...extra });
    res.assertStatus(201);
    return Number(res.body().message_id);
}

const ticketTokens = (id: number) =>
    admin()
        .from("account_access_tokens")
        .whereRaw("position(? in abilities) > 0", [`"support_ticket:${id}"`]);

test.group("Platform support: access, presence, merge and away", (group) => {
    let restore: () => void = () => undefined;
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        restore = setOperatorNotifierFetch(async () => new Response("{}", { status: 200 }));
    });
    group.each.teardown(() => restore());

    test("the token lives at most 30 minutes and never past the grant", ({ assert }) => {
        const now = new Date("2026-12-20T10:00:00Z");
        assert.equal(ticketTokenSeconds(new Date(now.getTime() + 72 * 3_600_000), now), 30 * 60);
        assert.equal(ticketTokenSeconds(new Date(now.getTime() + 5 * 60_000), now), 5 * 60);
        assert.equal(ticketTokenSeconds(new Date(now.getTime() - 1000), now), 0);
    });

    test("sign in as the requester: refused without a grant, capped by it, deleted on revoke", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "staff" });
        const id = await open(client, member);
        (await client.post(`${CONSOLE}/tickets/${id}/impersonate`)).assertStatus(401);
        const refused = await client.post(`${CONSOLE}/tickets/${id}/impersonate`).bearerToken(ops);
        refused.assertStatus(403);
        assert.equal(refused.body().errors[0].code, "E_SUPPORT_ACCESS_NOT_GRANTED");

        (await client.patch(`${SHOP}/tickets/${id}`).loginAs(member).json({ access_grant: true })).assertStatus(200);
        const until = new Date(Date.now() + 10 * 60_000);
        await admin().from("support_tickets").where("id", id).update({ access_granted_until: until });
        const grant = await client.post(`${CONSOLE}/tickets/${id}/impersonate`).bearerToken(ops);
        grant.assertStatus(200);
        grant.assertAgainstApiSpec();
        const token = grant.body().data.token as { value: string; expires_at: string };
        assert.isAtMost(new Date(token.expires_at).getTime(), until.getTime() + 1000);
        const membership = await client
            .get("/api/v1/admin/membership")
            .header("X-Raayti-Tenant", TEST_TENANT_SLUG)
            .bearerToken(token.value);
        membership.assertStatus(200);
        assert.equal(membership.body().data.impersonated_by, opsId);
        assert.lengthOf(await ticketTokens(id), 1);
        assert.lengthOf(await admin().from("tenant_impersonation_events").where("tenant_id", TEST_TENANT_ID), 1);

        (await client.patch(`${SHOP}/tickets/${id}`).loginAs(member).json({ access_grant: false })).assertStatus(200);
        assert.lengthOf(await ticketTokens(id), 0);
        (
            await client.get("/api/v1/admin/membership").header("X-Raayti-Tenant", TEST_TENANT_SLUG).bearerToken(token.value)
        ).assertStatus(401);
        (await client.post(`${CONSOLE}/tickets/${id}/impersonate`).bearerToken(ops)).assertStatus(403);
        await admin().from("tenant_impersonation_events").where("tenant_id", TEST_TENANT_ID).delete();
    });

    test("an impersonated read never moves the member's read position", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const id = await open(client, member);
        const messageId = await reply(client, id);
        const pinned = await staffBearer(member, impersonationAbilities(opsId, TEST_TENANT_ID));
        const read = await client
            .post(`${SHOP}/tickets/${id}/read`)
            .header("X-Raayti-Tenant", TEST_TENANT_SLUG)
            .bearerToken(pinned)
            .json({});
        read.assertStatus(200);
        const row = await admin()
            .from("support_ticket_participants")
            .where("ticket_id", id)
            .where("user_id", Number(member.id))
            .firstOrFail();
        assert.isBelow(Number(row.last_read_message_id ?? 0), messageId);
        const own = await client.post(`${SHOP}/tickets/${id}/read`).loginAs(member).json({});
        assert.equal(own.body().data.last_read_message_id, messageId);
    });

    test("typing an internal note is not shown to the shop; a public draft is", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const id = await open(client, member);
        const note = await client
            .post(`${CONSOLE}/tickets/${id}/presence`)
            .bearerToken(ops)
            .json({ state: "typing", visibility: "internal" });
        note.assertStatus(200);
        const quiet = await client.get(`${SHOP}/tickets/${id}`).loginAs(member);
        assert.isNull(quiet.body().data.agent_typing);
        (
            await client
                .post(`${CONSOLE}/tickets/${id}/presence`)
                .bearerToken(ops)
                .json({ state: "typing", visibility: "public" })
        ).assertStatus(200);
        const typing = await client.get(`${SHOP}/tickets/${id}`).loginAs(member);
        assert.isNotNull(typing.body().data.agent_typing);
    });

    test("merge: the shop sees the source's messages inline; a missing target is a 404", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const target = await open(client, member);
        const source = await open(client, member, { body: "یک مشکل دیگر: صفحهٔ پرداخت باز نمی‌شود، لطفاً بررسی کنید." });
        const missing = await client.post(`${CONSOLE}/tickets/${source}/merge`).bearerToken(ops).json({ target_id: 999_999_999 });
        missing.assertStatus(404);
        (await client.post(`${CONSOLE}/tickets/${source}/merge`).bearerToken(ops).json({ target_id: target })).assertStatus(200);
        const thread = await client.get(`${SHOP}/tickets/${target}`).loginAs(member);
        thread.assertStatus(200);
        thread.assertAgainstApiSpec();
        const messages = thread.body().data.messages as Array<{ body: string; merged_from_number: number | null }>;
        const sourceNumber = Number((await admin().from("support_tickets").where("id", source).firstOrFail()).number);
        const inline = messages.find((m) => m.body.includes("صفحهٔ پرداخت باز نمی‌شود"));
        assert.equal(inline?.merged_from_number, sourceNumber);
        assert.isTrue(messages.some((m) => m.merged_from_number === null));
    });

    test("away: solved tickets are released, and a reopened ticket is left unassigned", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const id = await open(client, member);
        await reply(client, id, { then_status: "solved" });
        assert.equal(
            Number((await admin().from("support_tickets").where("id", id).firstOrFail()).assignee_platform_user_id),
            opsId,
        );
        (await client.post(`${CONSOLE}/availability`).bearerToken(ops).json({ away: true })).assertStatus(200);
        const released = await admin().from("support_tickets").where("id", id).firstOrFail();
        assert.isNull(released.assignee_platform_user_id);
        await admin().from("support_tickets").where("id", id).update({ assignee_platform_user_id: opsId });
        (await client.post(`${SHOP}/tickets/${id}/messages`).loginAs(member).json({ body: "هنوز درست نشده است." })).assertStatus(
            201,
        );
        const reopened = await admin().from("support_tickets").where("id", id).firstOrFail();
        assert.equal(reopened.status, "open");
        assert.isNull(reopened.assignee_platform_user_id);
        (await client.post(`${CONSOLE}/availability`).bearerToken(ops).json({ away: false })).assertStatus(200);
    });
});
