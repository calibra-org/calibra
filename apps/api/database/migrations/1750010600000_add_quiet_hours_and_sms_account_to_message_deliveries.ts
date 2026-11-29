import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Quiet hours + per-shop SMS accounts on the messaging outbox.
 *
 * - `scheduled_for`: a non-urgent SMS enqueued inside the shop's quiet-hours window stays `queued`
 *   with this release instant. The delayed queue job fires then; the send job refuses to deliver
 *   earlier, and the sweep re-dispatches anything overdue, so the hold survives worker restarts.
 * - `sms_account`: which credentials sent the row — `platform` (env `SMS_*`) or `shop` (the shop's
 *   own provider account). Delivery reports are matched within the same account scope.
 */
export default class extends BaseSchema {
    protected tableName = "message_deliveries";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.timestamp("scheduled_for", { useTz: true }).nullable();
            table.string("sms_account", 16).nullable();
        });
        this.schema.raw(
            `CREATE INDEX "message_deliveries_queued_due_idx" ON "${this.tableName}" (coalesce(next_attempt_at, scheduled_for, created_at)) WHERE status = 'queued'`,
        );
        this.schema.raw(
            `ALTER TABLE "${this.tableName}" ADD CONSTRAINT "message_deliveries_sms_account_check" CHECK (sms_account IS NULL OR sms_account IN ('platform', 'shop'))`,
        );
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS "message_deliveries_queued_due_idx"`);
        this.schema.raw(`ALTER TABLE "${this.tableName}" DROP CONSTRAINT IF EXISTS "message_deliveries_sms_account_check"`);
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumn("scheduled_for");
            table.dropColumn("sms_account");
        });
    }
}
