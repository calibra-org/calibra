import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * "Was this review helpful?" votes. One row per (review, customer): `value` is `1` (helpful) or
 * `-1` (not helpful); switching updates the row, clearing deletes it. Tenant-scoped with FORCE RLS
 * like every per-shop table.
 *
 * `product_reviews.likes_count` / `dislikes_count` become denormalized counters of these rows,
 * maintained in the same transaction as every vote write (the list sorts by them, and reads vastly
 * outnumber votes). Until now nothing could vote, so any non-zero counter was copied in by an import
 * and is not backed by a voter: the counters restart at zero here so they always equal the rows.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("product_review_votes", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("review_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("product_reviews")
                .onDelete("CASCADE");
            table.bigInteger("customer_id").unsigned().notNullable().references("id").inTable("customers").onDelete("CASCADE");
            table.smallint("value").notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["review_id", "customer_id"], { indexName: "product_review_votes_review_customer_unique" });
            table.index(["customer_id"], "product_review_votes_customer_id_idx");
        });
        this.schema.raw(
            `ALTER TABLE "product_review_votes" ADD CONSTRAINT "product_review_votes_value_check" CHECK (value IN (-1, 1))`,
        );
        this.schema.raw(
            `ALTER TABLE "product_review_votes" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE "product_review_votes" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "product_review_votes" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(
            `CREATE POLICY "tenant_isolation" ON "product_review_votes" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`,
        );

        this.schema.raw(
            `UPDATE "product_reviews" SET likes_count = 0, dislikes_count = 0 WHERE likes_count <> 0 OR dislikes_count <> 0`,
        );
        this.schema.raw(
            `ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_vote_counts_check" CHECK (likes_count >= 0 AND dislikes_count >= 0)`,
        );
    }

    async down() {
        this.schema.raw(`ALTER TABLE "product_reviews" DROP CONSTRAINT IF EXISTS "product_reviews_vote_counts_check"`);
        this.schema.dropTable("product_review_votes");
    }
}
