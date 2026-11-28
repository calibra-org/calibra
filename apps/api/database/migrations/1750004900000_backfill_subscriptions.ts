import { BaseSchema } from "@adonisjs/lucid/schema";

import { backfillSubscriptions } from "#services/platform/subscription_backfill";

/**
 * Data step for the billing rollout: every existing live shop gets a subscription with
 * `auto_invoice = false` (see `backfillSubscriptions` for the rules). Idempotent, so re-running it
 * — or provisioning shops in between — never duplicates a row. `down` is a no-op: the tables are
 * dropped by their own migrations.
 */
export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            await backfillSubscriptions(db);
        });
    }

    async down() {}
}
