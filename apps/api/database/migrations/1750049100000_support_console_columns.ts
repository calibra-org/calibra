import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Raayti Support, the console half (`docs/support.md` §3, §4 "Jobs").
 *
 * - `support_tickets.unread_sms_message_id`: the newest operator reply whose «still unread after 10
 *   minutes» SMS was already decided, so the delayed job and the SLA sweep (which picks up a wait lost
 *   to a restart) never text twice for one reply.
 * - `platform_operator_availability.mentions_read_at` / `tickets_seen_at`: the console's polled
 *   unread badge (new mentions of the operator in internal notes, tickets opened since they last
 *   looked at the inbox).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("support_tickets", (table) => {
            table.bigInteger("unread_sms_message_id").unsigned().nullable();
        });
        this.schema.alterTable("platform_operator_availability", (table) => {
            table.timestamp("mentions_read_at", { useTz: true }).nullable();
            table.timestamp("tickets_seen_at", { useTz: true }).nullable();
        });
        this.schema.raw(
            `CREATE INDEX "support_ticket_messages_mentions_idx" ON "support_ticket_messages" USING gin (mentions) WHERE visibility = 'internal'`,
        );
        this.schema.raw(
            `CREATE INDEX "support_tickets_awaiting_idx" ON "support_tickets" (awaiting_since) WHERE status = 'awaiting_customer'`,
        );
        this.schema.raw(`CREATE INDEX "support_tickets_solved_idx" ON "support_tickets" (solved_at) WHERE status = 'solved'`);
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS "support_tickets_solved_idx"`);
        this.schema.raw(`DROP INDEX IF EXISTS "support_tickets_awaiting_idx"`);
        this.schema.raw(`DROP INDEX IF EXISTS "support_ticket_messages_mentions_idx"`);
        this.schema.alterTable("platform_operator_availability", (table) => {
            table.dropColumn("tickets_seen_at");
            table.dropColumn("mentions_read_at");
        });
        this.schema.alterTable("support_tickets", (table) => {
            table.dropColumn("unread_sms_message_id");
        });
    }
}
