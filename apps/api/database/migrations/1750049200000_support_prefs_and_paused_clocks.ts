import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
const TENANT_DEFAULT = "nullif(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Raayti Support, after review (`docs/support.md` §2 "Notifications for the requester", §4 SLA).
 *
 * - `support_notification_prefs`: one row per shop member with their per-channel switches for
 *   Support notices (in-app, email, SMS; all on when there is no row). Tenant-scoped, FORCE RLS.
 * - `support_tickets.sla_paused_calendar_minutes`: the time a ticket spent waiting on the shop or
 *   solved, in WALL minutes, kept next to `sla_paused_minutes` (now always BUSINESS minutes), so a
 *   priority change between urgent (calendar clock) and the rest re-plans the resolution target with
 *   the pause measured on the new policy's clock. Existing rows start with the one counter they had.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("support_tickets", (table) => {
            table.integer("sla_paused_calendar_minutes").notNullable().defaultTo(0);
        });
        this.schema.raw(`UPDATE "support_tickets" SET sla_paused_calendar_minutes = sla_paused_minutes`);

        this.schema.createTable("support_notification_prefs", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable();
            table.boolean("in_app").notNullable().defaultTo(true);
            table.boolean("email").notNullable().defaultTo(true);
            table.boolean("sms").notNullable().defaultTo(true);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.primary(["tenant_id", "user_id"], { constraintName: "support_notification_prefs_pkey" });
        });
        this.schema.raw(`ALTER TABLE "support_notification_prefs" ALTER COLUMN tenant_id SET DEFAULT ${TENANT_DEFAULT}`);
        this.schema.raw(`ALTER TABLE "support_notification_prefs" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "support_notification_prefs" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(
            `CREATE POLICY "tenant_isolation" ON "support_notification_prefs" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`,
        );
    }

    async down() {
        this.schema.dropTable("support_notification_prefs");
        this.schema.alterTable("support_tickets", (table) => {
            table.dropColumn("sla_paused_calendar_minutes");
        });
    }
}
