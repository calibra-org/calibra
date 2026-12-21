import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";
import { DateTime } from "luxon";

import { bootstrapRoles } from "#services/db_roles";
import env from "#start/env";
import { dropOtherTenant, ensureOtherTenant, OTHER_TENANT_ID } from "#tests/helpers/other_tenant";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/**
 * Support tables under the production runtime role `raayti_app` (NOBYPASSRLS), at the schema level
 * (`docs/support.md` §4): a shop sees only its own tickets, messages, attachments, events,
 * participants, deflections and incident follows; no GUC sees nothing; `WITH CHECK` refuses a row
 * for another shop; composite foreign keys refuse a child that names another shop's ticket; the
 * ticket number is one global sequence; the CHECKs keep internal notes operator-only.
 */
const APP_CONNECTION = "support_rls_app";

const TABLES = [
    "support_tickets",
    "support_ticket_messages",
    "support_ticket_attachments",
    "support_ticket_events",
    "support_ticket_participants",
    "support_deflections",
    "support_incident_subscriptions",
    "support_notification_prefs",
] as const;

interface Seeded {
    ticketId: number;
    number: number;
    messageId: number;
}

let incidentId = 0;

/** One ticket graph for `tenantId` (as the suite superuser, which bypasses RLS). */
async function seedTicket(tenantId: number, key: string): Promise<Seeded> {
    const su = db.connection();
    const now = DateTime.utc().toSQL()!;
    const [ticket] = await su
        .table("support_tickets")
        .insert({
            tenant_id: tenantId,
            requester_user_id: 1,
            subject: `تیکت ${key}`,
            category_key: "payments",
            priority: "high",
            status: "new",
            search_text: `rls ${key}`,
            created_at: now,
            updated_at: now,
        })
        .returning(["id", "number"]);
    const ticketId = Number(ticket.id);
    const [message] = await su
        .table("support_ticket_messages")
        .insert({
            tenant_id: tenantId,
            ticket_id: ticketId,
            author_kind: "member",
            author_user_id: 1,
            body: `پیام ${key}`,
            body_text: `پیام ${key}`,
        })
        .returning("id");
    const messageId = Number(message.id);
    await su.table("support_ticket_attachments").insert({
        tenant_id: tenantId,
        ticket_id: ticketId,
        message_id: messageId,
        disk_key: `support/tenants/${tenantId}/tickets/${ticketId}/rls-${key}`,
        filename: "a.png",
        mime: "image/png",
        size: 10,
        sha256: "a".repeat(64),
        uploaded_by_kind: "member",
        uploaded_by_id: 1,
    });
    await su.table("support_ticket_events").insert({
        tenant_id: tenantId,
        ticket_id: ticketId,
        kind: "created",
        actor_kind: "member",
        actor_id: 1,
    });
    await su
        .table("support_ticket_participants")
        .insert({ tenant_id: tenantId, ticket_id: ticketId, user_id: 1, role: "requester" });
    await su.table("support_deflections").insert({ tenant_id: tenantId, user_id: 1, query_text: key });
    await su
        .table("support_incident_subscriptions")
        .insert({ tenant_id: tenantId, incident_id: incidentId, user_id: Number(ticketId) });
    await su.table("support_notification_prefs").insert({ tenant_id: tenantId, user_id: Number(ticketId), sms: false });
    return { ticketId, number: Number(ticket.number), messageId };
}

async function clearSupport(): Promise<void> {
    const su = db.connection();
    const tenants = [TEST_TENANT_ID, OTHER_TENANT_ID];
    await su.from("support_tickets").whereIn("tenant_id", tenants).update({ merged_into_id: null, followup_of_id: null });
    await su.from("support_tickets").whereIn("tenant_id", tenants).delete();
    await su.from("support_deflections").whereIn("tenant_id", tenants).delete();
    await su.from("support_incident_subscriptions").whereIn("tenant_id", tenants).delete();
    await su.from("support_notification_prefs").whereIn("tenant_id", tenants).delete();
    await su.from("support_incidents").where("title", "RLS incident").delete();
}

/** Runs `run` and answers the Postgres error code it failed with, or `null` when it succeeded. */
async function failureCode(run: () => Promise<unknown>): Promise<string | null> {
    try {
        await run();
        return null;
    } catch (error) {
        return (error as { code?: string }).code ?? "unknown";
    }
}

test.group("Support tables: tenant isolation (raayti_app)", (group) => {
    let mine: Seeded[] = [];
    let theirs: Seeded;

    group.setup(async () => {
        await bootstrapRoles(db.connection(), {
            appUser: "raayti_app",
            appPassword: "raayti_app",
            adminUser: "raayti_admin",
            adminPassword: "raayti_admin",
        });
        await ensureOtherTenant();
        await clearSupport();
        const [incident] = await db.connection().table("support_incidents").insert({ title: "RLS incident" }).returning("id");
        incidentId = Number(incident.id);
        mine = [await seedTicket(TEST_TENANT_ID, "a1"), await seedTicket(TEST_TENANT_ID, "a2")];
        theirs = await seedTicket(OTHER_TENANT_ID, "b1");
        await seedTicket(OTHER_TENANT_ID, "b2");

        db.manager.add(APP_CONNECTION, {
            client: "pg",
            connection: {
                host: env.get("DB_HOST"),
                port: env.get("DB_PORT"),
                user: "raayti_app",
                password: "raayti_app",
                database: env.get("DB_DATABASE"),
            },
        });

        return async () => {
            await db.manager.close(APP_CONNECTION, true);
            await clearSupport();
            await dropOtherTenant();
        };
    });

    async function countsFor(tenantId: number | null): Promise<Record<string, number>> {
        return db.connection(APP_CONNECTION).transaction(async (trx) => {
            if (tenantId !== null) {
                await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(tenantId)]);
            }
            const out: Record<string, number> = {};
            for (const table of TABLES) {
                const res = await trx.rawQuery(`SELECT count(*)::int AS count FROM "${table}"`);
                out[table] = res.rows[0].count as number;
            }
            return out;
        });
    }

    test("each shop sees only its own rows in every support table", async ({ assert }) => {
        const all = (n: number) => Object.fromEntries(TABLES.map((table) => [table, n]));
        assert.deepEqual(await countsFor(TEST_TENANT_ID), all(2));
        assert.deepEqual(await countsFor(OTHER_TENANT_ID), all(2));
        assert.deepEqual(await countsFor(null), all(0), "fail-closed without a tenant");
    });

    test("a foreign ticket is invisible by id and cannot be updated", async ({ assert }) => {
        await db.connection(APP_CONNECTION).transaction(async (trx) => {
            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(TEST_TENANT_ID)]);
            assert.lengthOf(await trx.from("support_tickets").where("id", theirs.ticketId), 0);
            assert.lengthOf(await trx.from("support_tickets").where("number", theirs.number), 0);
            const updated = await trx.from("support_tickets").where("id", theirs.ticketId).update({ status: "open" });
            assert.equal(Number(updated), 0);
        });
        const after = await db.connection().from("support_tickets").where("id", theirs.ticketId).firstOrFail();
        assert.equal(after.status, "new");
    });

    test("tenant_id defaults from the GUC and WITH CHECK refuses another shop's row", async ({ assert }) => {
        const id = await db.connection(APP_CONNECTION).transaction(async (trx) => {
            await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(TEST_TENANT_ID)]);
            const [row] = await trx
                .table("support_tickets")
                .insert({ subject: "GUC default", requester_user_id: 2, search_text: "" })
                .returning(["id", "tenant_id"]);
            assert.equal(Number(row.tenant_id), TEST_TENANT_ID);
            return Number(row.id);
        });
        await db.connection().from("support_tickets").where("id", id).delete();

        const code = await failureCode(() =>
            db.connection(APP_CONNECTION).transaction(async (trx) => {
                await trx.rawQuery("SELECT set_config('app.current_tenant', ?, true)", [String(TEST_TENANT_ID)]);
                await trx.table("support_tickets").insert({ tenant_id: OTHER_TENANT_ID, subject: "leak", search_text: "" });
            }),
        );
        assert.equal(code, "42501");
    });

    test("composite foreign keys refuse children of another shop's ticket", async ({ assert }) => {
        const su = db.connection();
        const [a] = mine;
        const attempts: Array<[string, () => Promise<unknown>]> = [
            [
                "message on a foreign ticket",
                () =>
                    su.table("support_ticket_messages").insert({
                        tenant_id: TEST_TENANT_ID,
                        ticket_id: theirs.ticketId,
                        author_kind: "member",
                        author_user_id: 1,
                        body: "x",
                        body_text: "x",
                    }),
            ],
            [
                "attachment on a foreign message",
                () =>
                    su.table("support_ticket_attachments").insert({
                        tenant_id: TEST_TENANT_ID,
                        ticket_id: a!.ticketId,
                        message_id: theirs.messageId,
                        disk_key: "support/tenants/x/leak",
                        filename: "x",
                        mime: "text/plain",
                        size: 1,
                        sha256: "b".repeat(64),
                        uploaded_by_kind: "member",
                        uploaded_by_id: 1,
                    }),
            ],
            [
                "event on a foreign ticket",
                () =>
                    su
                        .table("support_ticket_events")
                        .insert({ tenant_id: TEST_TENANT_ID, ticket_id: theirs.ticketId, kind: "status", actor_kind: "system" }),
            ],
            [
                "participant on a foreign ticket",
                () =>
                    su
                        .table("support_ticket_participants")
                        .insert({ tenant_id: TEST_TENANT_ID, ticket_id: theirs.ticketId, user_id: 9, role: "cc" }),
            ],
            [
                "merge into a foreign ticket",
                () =>
                    su
                        .from("support_tickets")
                        .where("id", a!.ticketId)
                        .update({ status: "closed", closed_at: DateTime.utc().toSQL(), merged_into_id: theirs.ticketId }),
            ],
            [
                "follow-up of a foreign ticket",
                () => su.from("support_tickets").where("id", a!.ticketId).update({ followup_of_id: theirs.ticketId }),
            ],
        ];
        for (const [label, run] of attempts) {
            assert.equal(await failureCode(run), "23503", label);
        }
    });

    test("ticket numbers come from one global sequence", async ({ assert }) => {
        const numbers = [...mine.map((s) => s.number), theirs.number];
        assert.equal(new Set(numbers).size, numbers.length);
        for (const n of numbers) assert.isAtLeast(n, 1000);
        const code = await failureCode(() =>
            db
                .connection()
                .table("support_tickets")
                .insert({ tenant_id: OTHER_TENANT_ID, number: mine[0]!.number, subject: "dup", search_text: "" }),
        );
        assert.equal(code, "23505");
    });

    test("CHECKs: internal notes are operator-only; statuses, priorities and CSAT are closed sets", async ({ assert }) => {
        const su = db.connection();
        const [a] = mine;
        const checks: Array<[string, () => Promise<unknown>]> = [
            [
                "internal note by a member",
                () =>
                    su.table("support_ticket_messages").insert({
                        tenant_id: TEST_TENANT_ID,
                        ticket_id: a!.ticketId,
                        author_kind: "member",
                        author_user_id: 1,
                        visibility: "internal",
                        body: "x",
                        body_text: "x",
                    }),
            ],
            [
                "operator message without an operator id",
                () =>
                    su.table("support_ticket_messages").insert({
                        tenant_id: TEST_TENANT_ID,
                        ticket_id: a!.ticketId,
                        author_kind: "operator",
                        author_user_id: 1,
                        body: "x",
                        body_text: "x",
                    }),
            ],
            ["unknown status", () => su.from("support_tickets").where("id", a!.ticketId).update({ status: "pending" })],
            ["unknown priority", () => su.from("support_tickets").where("id", a!.ticketId).update({ priority: "critical" })],
            ["CSAT out of range", () => su.from("support_tickets").where("id", a!.ticketId).update({ csat_score: 5 })],
            ["solved without solved_at", () => su.from("support_tickets").where("id", a!.ticketId).update({ status: "solved" })],
        ];
        for (const [label, run] of checks) {
            assert.equal(await failureCode(run), "23514", label);
        }
        const ok = await failureCode(() =>
            su.table("support_ticket_messages").insert({
                tenant_id: TEST_TENANT_ID,
                ticket_id: a!.ticketId,
                author_kind: "operator",
                author_platform_user_id: 1,
                visibility: "internal",
                body: "یادداشت داخلی",
                body_text: "یادداشت داخلی",
            }),
        );
        assert.isNull(ok);
    });
});

test.group("Support control-plane seed", () => {
    test("the system seed wrote the owner's calendar, the SLA matrix, topics and holidays, once", async ({ assert }) => {
        const admin = db.connection("postgres_admin");
        const calendar = await admin.from("support_business_calendar").where("id", 1).firstOrFail();
        assert.equal(calendar.timezone, "Asia/Tehran");
        assert.deepEqual(calendar.weekly.thu, [{ start: "09:00", end: "13:00" }]);
        assert.deepEqual(calendar.weekly.fri, []);
        assert.equal(calendar.starter_seed_version, 2);
        assert.equal(calendar.holidays_seeded_through, 1406);

        const policies = await admin.from("support_sla_policies").where("plan_tier", "starter").orderBy("first_response_min");
        assert.deepEqual(
            policies.map((p) => [p.priority, p.first_response_min, p.clock]),
            [
                ["urgent", 60, "calendar"],
                ["high", 240, "business"],
                ["normal", 480, "business"],
                ["low", 960, "business"],
            ],
        );
        const categories = await admin.from("support_categories").orderBy("position").select("key", "default_team");
        assert.equal(categories[0]!.key, "payments");
        assert.includeMembers(
            categories.map((c) => c.key),
            ["feedback", "feature_request", "other"],
        );
        assert.isAtLeast(Number((await admin.from("support_holidays").count("* as n"))[0].n), 50);

        /** A re-run adds nothing back after an operator deletes a starter macro. */
        const macro = await admin.from("support_macros").where("key", "ask-details").firstOrFail();
        await admin.from("support_macros").where("id", macro.id).delete();
        try {
            const { default: SupportSeeder } = await import("#database/seed_modules/system/support_seeder");
            await new SupportSeeder(admin).run();
            assert.isNull(await admin.from("support_macros").where("key", "ask-details").first());
        } finally {
            /** `actions` is a jsonb array: node-pg would send a bare JS array as a Postgres array. */
            await admin.table("support_macros").insert({ ...macro, id: undefined, actions: JSON.stringify(macro.actions) });
        }
    });
});
