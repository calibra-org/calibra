import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Storage per shop (`SUM(size_bytes)` over `media`) is read by the console on most pages: the fleet
 * table, a shop's usage counters and metrics, the health score. Each sum scanned the whole table,
 * because `media` rows carry wide `attributes` (the image variants): 18 ms for four shops on a
 * 19k-row copy. This index holds the two columns those sums read, so they become index-only scans
 * (2 ms for four shops, 0.5 ms for one).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`CREATE INDEX IF NOT EXISTS "media_tenant_size_idx" ON "media" ("tenant_id") INCLUDE ("size_bytes")`);
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS "media_tenant_size_idx"`);
    }
}
