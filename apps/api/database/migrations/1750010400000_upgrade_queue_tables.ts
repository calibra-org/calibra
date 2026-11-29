import { BaseSchema } from "@adonisjs/lucid/schema";
import { KnexQueueSchemaService } from "@adonisjs/queue/drivers/knex_adapter";

/**
 * Brings queue tables created by `@adonisjs/queue` 0.6 (`@boringnode/queue` < 0.8) up to the
 * schema the installed version expects — the same steps `node ace queue:migrate` runs: schedule
 * dates move to epoch-millisecond `bigint` columns (exact on Postgres) and the jobs table gains
 * the dedup columns + unique `(queue, dedup_id)` index. Every step is idempotent, so on a fresh
 * database (tables already created in the new shape) this is a no-op.
 *
 * Stop running queue workers on the previous version before migrating.
 */
export default class extends BaseSchema {
    async up() {
        const schemaService = new KnexQueueSchemaService(this.db.getWriteClient());
        if (await schemaService.needsScheduleDatesMigration("queue_schedules")) {
            await schemaService.migrateScheduleDates("queue_schedules");
        }
        await schemaService.addDedupColumns("queue_jobs");
    }

    /** One-way storage upgrade — the previous queue version cannot read the new columns anyway. */
    async down() {}
}
