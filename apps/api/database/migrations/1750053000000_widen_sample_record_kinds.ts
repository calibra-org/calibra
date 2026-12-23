import { BaseSchema } from "@adonisjs/lucid/schema";

/** Closed sets, mirrored from `#services/samples/sample_kinds`. */
const KINDS_BEFORE = "'product', 'category', 'customer', 'order', 'media'";
const ADDED = "'brand', 'tag', 'attribute', 'collection'";

/** A new shop is filled with a whole sample shop now (`docs/samples.md`), so its brands, tags, attributes and collections are marked too. */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`ALTER TABLE "sample_records" DROP CONSTRAINT "sample_records_kind_check"`);
        this.schema.raw(
            `ALTER TABLE "sample_records" ADD CONSTRAINT "sample_records_kind_check" CHECK (entity_kind IN (${KINDS_BEFORE}, ${ADDED}))`,
        );
    }

    async down() {
        this.schema.raw(`DELETE FROM "sample_records" WHERE entity_kind IN (${ADDED})`);
        this.schema.raw(`ALTER TABLE "sample_records" DROP CONSTRAINT "sample_records_kind_check"`);
        this.schema.raw(
            `ALTER TABLE "sample_records" ADD CONSTRAINT "sample_records_kind_check" CHECK (entity_kind IN (${KINDS_BEFORE}))`,
        );
    }
}
