import { BaseSchema } from "@adonisjs/lucid/schema";
import { KnexQueueSchemaService } from "@adonisjs/queue/drivers/knex_adapter";

/**
 * @adonisjs/queue's database driver expects two tables: `jobs` (the work queue) and `schedules`
 * (cron entries). `KnexQueueSchemaService` builds them with the right indexes for the worker's
 * polling query — we just call into it from `up` / `down`. No hand-maintained DDL, so future
 * version bumps of the queue package pick up schema migrations transparently.
 */
export default class extends BaseSchema {
    async up() {
        const schemaService = new KnexQueueSchemaService(this.db.getWriteClient());
        await schemaService.createJobsTable();
        await schemaService.createSchedulesTable();
    }

    async down() {
        const schemaService = new KnexQueueSchemaService(this.db.getWriteClient());
        await schemaService.dropSchedulesTable();
        await schemaService.dropJobsTable();
    }
}
