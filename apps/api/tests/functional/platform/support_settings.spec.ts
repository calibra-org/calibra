import cache from "@adonisjs/cache/services/main";
import testUtils from "@adonisjs/core/services/test_utils";
import db from "@adonisjs/lucid/services/db";
import type { ApiClient } from "@japa/api-client";
import { test } from "@japa/runner";

import PlatformUser from "#models/platform_user";
import type User from "#models/user";
import { createMember } from "#tests/helpers/members";
import { operatorToken } from "#tests/helpers/platform";

/**
 * Raayti Support's console settings, incidents, feature requests and reports (`docs/support.md` §3,
 * §5): owner-only catalog writes (403 for staff), personal vs shared macros and views, macro preview
 * and macro actions on send, topic drag order, team members, the calendar check, holidays, the SLA
 * matrix no-op, incident broadcast and resolve, feature votes and shipping, and the report shape.
 * The catalog tables survive truncation, so every row a test adds is removed again.
 */

const BASE = "/api/v1/platform/support";
const SHOP = "/api/v1/admin/support";
const BODY = "درگاه پرداخت از دیروز خطا می‌دهد و مشتری‌ها نمی‌توانند پرداخت کنند.";
const STAFF_EMAIL = "support-settings-staff@raayti.test";
const PREFIX = "zz_spec";

const dataOf = <T = any>(body: unknown) => (body as { data: T }).data;
const codeOf = (body: unknown) => (body as { errors: Array<{ code: string }> }).errors[0]?.code;
const admin = () => db.connection("postgres_admin");
const as = (token: string) => ({ Authorization: `Bearer ${token}` });

let owner = "";
let staff = "";

async function login(client: ApiClient): Promise<void> {
    owner = await operatorToken(client);
    await PlatformUser.firstOrCreate(
        { email: STAFF_EMAIL },
        { email: STAFF_EMAIL, passwordHash: "Passw0rd1!", name: "کاوه", role: "staff" },
    );
    const res = await client.post("/api/v1/platform/auth/login").json({ email: STAFF_EMAIL, password: "Passw0rd1!" });
    staff = res.body().data.token.value as string;
}

async function open(client: ApiClient, member: User): Promise<{ id: number; number: number }> {
    const res = await client.post(`${SHOP}/tickets`).loginAs(member).json({ body: BODY });
    res.assertStatus(201);
    return dataOf(res.body());
}

async function cleanup(): Promise<void> {
    await admin().from("support_macros").where("title", "like", `${PREFIX}%`).delete();
    await admin().from("support_categories").where("key", "like", `${PREFIX}%`).delete();
    await admin().from("support_teams").where("key", "like", `${PREFIX}%`).delete();
    await admin().from("support_holidays").where("title", "like", `${PREFIX}%`).delete();
    await admin().from("support_help_snippets").where("title", "like", `${PREFIX}%`).delete();
    await admin().from("support_sla_policies").where("plan_tier", "like", `${PREFIX}%`).delete();
}

test.group("Platform support settings", (group) => {
    group.each.setup(async () => {
        const truncate = await testUtils.db().truncate();
        await truncate();
        await cache.clear();
        await cleanup();
    });
    group.each.teardown(cleanup);
    group.teardown(async () => {
        await admin().from("platform_users").where("email", STAFF_EMAIL).delete();
    });

    test("catalog writes are the console owner's; reads are anyone's", async ({ client, assert }) => {
        await login(client);
        const list = await client.get(`${BASE}/categories`).headers(as(staff));
        list.assertStatus(200);
        list.assertAgainstApiSpec();
        const denied = await client
            .post(`${BASE}/categories`)
            .headers(as(staff))
            .json({ key: `${PREFIX}_x`, name: { fa: "آزمایش" } });
        denied.assertStatus(403);
        assert.equal(codeOf(denied.body()), "E_PLATFORM_ROLE");
        (await client.put(`${BASE}/calendar`).headers(as(staff)).json({ half_day_end: "12:00" })).assertStatus(403);
        (await client.get(`${BASE}/categories`)).assertStatus(401);
        for (const path of ["teams", "sla-policies", "calendar", "holidays", "snippets", "macros", "views"]) {
            const res = await client.get(`${BASE}/${path}`).headers(as(staff));
            res.assertStatus(200);
            res.assertAgainstApiSpec();
        }
    });

    test("topics: create, drag order, same-value no-op, the fallback can't go", async ({ client, assert }) => {
        await login(client);
        const created = await client
            .post(`${BASE}/categories`)
            .headers(as(owner))
            .json({ key: `${PREFIX}_tax`, name: { fa: "مالیات" }, default_team: "billing", default_priority: "high" });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        const topic = dataOf<{ id: number; position: number; name: { en: string } }>(created.body());
        assert.equal(topic.name.en, "مالیات");

        const same = await client.patch(`${BASE}/categories/${topic.id}`).headers(as(owner)).json({ default_priority: "high" });
        same.assertStatus(200);
        same.assertAgainstApiSpec();
        assert.isFalse(same.body().changed);

        const all = dataOf<Array<{ id: number; key: string }>>(
            (await client.get(`${BASE}/categories`).headers(as(owner))).body(),
        );
        const ids = all.map((c) => c.id);
        const moved = [topic.id, ...ids.filter((id) => id !== topic.id)];
        const reorder = await client.post(`${BASE}/categories/reorder`).headers(as(owner)).json({ ids: moved });
        reorder.assertStatus(200);
        reorder.assertAgainstApiSpec();
        assert.equal(dataOf<Array<{ id: number }>>(reorder.body())[0]!.id, topic.id);
        assert.isTrue(reorder.body().changed);
        const bad = await client
            .post(`${BASE}/categories/reorder`)
            .headers(as(owner))
            .json({ ids: moved.slice(1) });
        assert.equal(codeOf(bad.body()), "E_SUPPORT_REORDER");
        (await client.post(`${BASE}/categories/reorder`).headers(as(owner)).json({ ids })).assertStatus(200);

        const other = all.find((c) => c.key === "other")!;
        const fallback = await client.delete(`${BASE}/categories/${other.id}`).headers(as(owner));
        fallback.assertStatus(409);
        assert.equal(codeOf(fallback.body()), "E_SUPPORT_CATEGORY_FALLBACK");
        (await client.delete(`${BASE}/categories/${topic.id}`).headers(as(owner))).assertStatus(204);
    });

    test("teams with members; calendar problems are 422; holidays and SLA rows", async ({ client, assert }) => {
        await login(client);
        const staffId = Number((await admin().from("platform_users").where("email", STAFF_EMAIL).firstOrFail()).id);
        const team = await client
            .post(`${BASE}/teams`)
            .headers(as(owner))
            .json({ key: `${PREFIX}_vip`, name: { fa: "ویژه" }, members: [{ platform_user_id: staffId, is_lead: true }] });
        team.assertStatus(201);
        team.assertAgainstApiSpec();
        const created = dataOf<{ id: number; members: Array<{ platform_user_id: number; is_lead: boolean }> }>(team.body());
        assert.deepEqual(
            created.members.map((m) => [m.platform_user_id, m.is_lead]),
            [[staffId, true]],
        );
        const same = await client
            .patch(`${BASE}/teams/${created.id}`)
            .headers(as(owner))
            .json({ members: [{ platform_user_id: staffId, is_lead: true }] });
        assert.isFalse(same.body().changed);
        const unknown = await client
            .patch(`${BASE}/teams/${created.id}`)
            .headers(as(owner))
            .json({ members: [{ platform_user_id: 999_999 }] });
        assert.equal(codeOf(unknown.body()), "E_SUPPORT_OPERATOR");

        const broken = await client
            .put(`${BASE}/calendar`)
            .headers(as(owner))
            .json({ weekly: { sat: [{ start: "18:00", end: "09:00" }] } });
        broken.assertStatus(422);
        assert.equal(codeOf(broken.body()), "E_SUPPORT_CALENDAR");
        const calendar = dataOf<{ half_day_end: string }>((await client.get(`${BASE}/calendar`).headers(as(owner))).body());
        const noop = await client.put(`${BASE}/calendar`).headers(as(owner)).json({ half_day_end: calendar.half_day_end });
        noop.assertStatus(200);
        noop.assertAgainstApiSpec();
        assert.isFalse(noop.body().changed);

        const holiday = await client
            .post(`${BASE}/holidays`)
            .headers(as(owner))
            .json({ date: "2099-03-21", title: `${PREFIX} نوروز`, kind: "custom" });
        holiday.assertStatus(201);
        holiday.assertAgainstApiSpec();
        const holidayId = dataOf<{ id: number; date: string }>(holiday.body()).id;
        assert.equal(dataOf<{ date: string }>(holiday.body()).date, "2099-03-21");
        const shifted = await client.patch(`${BASE}/holidays/${holidayId}`).headers(as(owner)).json({ date: "2099-03-22" });
        assert.equal(dataOf<{ date: string }>(shifted.body()).date, "2099-03-22");
        const ranged = await client.get(`${BASE}/holidays`).headers(as(owner)).qs({ from: "2099-01-01" });
        assert.lengthOf(dataOf<unknown[]>(ranged.body()), 1);

        const policies = dataOf<Array<{ id: number; first_response_min: number }>>(
            (await client.get(`${BASE}/sla-policies`).headers(as(owner))).body(),
        );
        const row = policies[0]!;
        const slaNoop = await client
            .patch(`${BASE}/sla-policies/${row.id}`)
            .headers(as(owner))
            .json({ first_response_min: row.first_response_min });
        slaNoop.assertStatus(200);
        slaNoop.assertAgainstApiSpec();
        assert.isFalse(slaNoop.body().changed);
    });

    test("macros: personal for anyone, shared for the owner; preview renders; send applies actions", async ({
        client,
        assert,
    }) => {
        await login(client);
        const shared = await client
            .post(`${BASE}/macros`)
            .headers(as(staff))
            .json({ title: `${PREFIX} shared`, body: "x", shared: true });
        shared.assertStatus(403);
        const personal = await client
            .post(`${BASE}/macros`)
            .headers(as(staff))
            .json({
                title: `${PREFIX} سلام`,
                body: "{{member.first_name|همکار گرامی}}، تیکت #{{ticket.number}} در {{shop.name}} بررسی شد. {{agent.first_name}}",
                actions: { status: "awaiting_customer", tags: ["checked"], priority: "high" },
            });
        personal.assertStatus(201);
        personal.assertAgainstApiSpec();
        const macroId = dataOf<{ id: number }>(personal.body()).id;
        const hidden = await client.get(`${BASE}/macros`).headers(as(owner)).qs({ q: PREFIX });
        assert.lengthOf(dataOf<unknown[]>(hidden.body()), 0);

        const member = await createMember({ role: "owner", displayName: "مینا کریمی" });
        const ticket = await open(client, member);
        const preview = await client
            .post(`${BASE}/tickets/${ticket.id}/macro-preview`)
            .headers(as(staff))
            .json({ macro_id: macroId });
        preview.assertStatus(200);
        preview.assertAgainstApiSpec();
        const body = dataOf<{ body: string }>(preview.body()).body;
        assert.include(body, "مینا،");
        assert.include(body, `#${ticket.number}`);
        assert.include(body, "کاوه");

        const sent = await client
            .post(`${BASE}/tickets/${ticket.id}/messages`)
            .headers(as(staff))
            .json({ body, visibility: "public", macro_id: macroId });
        sent.assertStatus(201);
        const detail = dataOf<{
            status: string;
            priority: string;
            tags: string[];
            messages: Array<{ via_macro_id: number | null }>;
        }>(sent.body());
        assert.equal(detail.status, "awaiting_customer");
        assert.equal(detail.priority, "high");
        assert.deepEqual(detail.tags, ["checked"]);
        assert.equal(detail.messages.at(-1)!.via_macro_id, macroId);
        const usage = await admin().from("support_macros").where("id", macroId).firstOrFail();
        assert.equal(usage.usage_count, 1);

        const foreign = await client
            .patch(`${BASE}/macros/${macroId}`)
            .headers(as(owner))
            .json({ title: `${PREFIX} x` });
        foreign.assertStatus(404);
    });

    test("saved views filter the inbox", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const ticket = await open(client, member);
        await admin().from("support_tickets").where("id", ticket.id).update({ priority: "urgent" });
        await open(client, member);
        const view = await client
            .post(`${BASE}/views`)
            .headers(as(staff))
            .json({ name: "فوری‌ها", filters: { priority: ["urgent"], junk: 1 } });
        view.assertStatus(201);
        view.assertAgainstApiSpec();
        const created = dataOf<{ id: number; filters: Record<string, unknown> }>(view.body());
        assert.deepEqual(created.filters, { priority: ["urgent"] });
        const list = await client.get(`${BASE}/tickets`).headers(as(staff)).qs({ view_id: created.id });
        assert.deepEqual(
            dataOf<Array<{ id: number }>>(list.body()).map((r) => r.id),
            [ticket.id],
        );
        (await client.get(`${BASE}/tickets`).headers(as(owner)).qs({ view_id: created.id })).assertStatus(404);
    });

    test("incidents: link, broadcast an update, resolve solves linked tickets", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const ticket = await open(client, member);
        const created = await client
            .post(`${BASE}/incidents`)
            .headers(as(owner))
            .json({ title: "اختلال درگاه زرین‌پال", body: "در حال بررسی هستیم.", affected_categories: ["payments"] });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        const incidentId = dataOf<{ id: number }>(created.body()).id;
        const link = await client.patch(`${BASE}/tickets/${ticket.id}`).headers(as(owner)).json({ incident_id: incidentId });
        link.assertStatus(200);

        const update = await client
            .post(`${BASE}/incidents/${incidentId}/updates`)
            .headers(as(owner))
            .json({ status: "identified", body: "علت پیدا شد." });
        update.assertStatus(201);
        update.assertAgainstApiSpec();
        assert.equal(update.body().broadcast, 1);
        const shop = await client.get(`${SHOP}/tickets/${ticket.id}`).loginAs(member);
        const last = dataOf<{ messages: Array<{ body: string }> }>(shop.body()).messages.at(-1)!;
        assert.include(last.body, "علت پیدا شد");

        const resolved = await client
            .post(`${BASE}/incidents/${incidentId}/updates`)
            .headers(as(owner))
            .json({ status: "resolved", body: "برطرف شد." });
        assert.equal(resolved.body().solved, 1);
        const row = await admin().from("support_tickets").where("id", ticket.id).firstOrFail();
        assert.equal(row.status, "solved");
        const inUse = await client.delete(`${BASE}/incidents/${incidentId}`).headers(as(owner));
        inUse.assertStatus(409);
        const list = await client.get(`${BASE}/incidents`).headers(as(owner));
        list.assertAgainstApiSpec();
        assert.equal(dataOf<Array<{ status: string }>>(list.body())[0]!.status, "resolved");
    });

    test("feature requests: votes count shops, shipping is stamped once", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const a = await open(client, member);
        const b = await open(client, member);
        const created = await client.post(`${BASE}/feature-requests`).headers(as(owner)).json({ title: "خروجی اکسل سفارش‌ها" });
        created.assertStatus(201);
        created.assertAgainstApiSpec();
        const id = dataOf<{ id: number }>(created.body()).id;
        for (const t of [a, b]) {
            (await client.patch(`${BASE}/tickets/${t.id}`).headers(as(owner)).json({ feature_request_id: id })).assertStatus(200);
        }
        const list = await client.get(`${BASE}/feature-requests`).headers(as(owner));
        list.assertAgainstApiSpec();
        assert.equal(dataOf<Array<{ votes_count: number }>>(list.body())[0]!.votes_count, 1);
        const shipped = await client.patch(`${BASE}/feature-requests/${id}`).headers(as(owner)).json({ status: "shipped" });
        shipped.assertStatus(200);
        shipped.assertAgainstApiSpec();
        assert.equal(shipped.body().notified, 2);
        assert.isString(dataOf<{ shipped_at: string }>(shipped.body()).shipped_at);
        const again = await client.patch(`${BASE}/feature-requests/${id}`).headers(as(owner)).json({ status: "shipped" });
        assert.isFalse(again.body().changed);
    });

    test("reports: shape, first response and CSAT", async ({ client, assert }) => {
        await login(client);
        const member = await createMember({ role: "owner" });
        const ticket = await open(client, member);
        await client
            .post(`${BASE}/tickets/${ticket.id}/messages`)
            .headers(as(owner))
            .json({ body: "حل شد.", visibility: "public", then_status: "solved" });
        await admin().from("support_tickets").where("id", ticket.id).update({ csat_score: 3, csat_at: new Date() });
        const res = await client.get(`${BASE}/reports`).headers(as(owner));
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const report = dataOf<{
            first_response: { business: { n: number } };
            csat: { score: number; count: number };
            kpis: { csat_30d: number };
            heatmap: number[][];
        }>(res.body());
        assert.equal(report.first_response.business.n, 1);
        assert.deepEqual([report.csat.score, report.csat.count], [100, 1]);
        assert.equal(report.kpis.csat_30d, 100);
        assert.lengthOf(report.heatmap, 7);
        const wide = await client.get(`${BASE}/reports`).headers(as(owner)).qs({ from: "2020-01-01", to: "2026-01-01" });
        wide.assertStatus(422);
    });
});
