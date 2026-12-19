import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
const TENANT_DEFAULT = "nullif(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Blog comments «دیدگاه‌ها» (`apps/web/docs/blog.md` §7).
 *
 * - `shop_posts.comments_enabled`: the per-post switch (default on). Off closes the post to new
 *   comments and replies; the approved ones stay readable.
 * - `shop_posts.comments_count`: the post's PUBLIC comment count (approved comments whose thread
 *   root is approved too), denormalized so cards and the cached post payload carry it without a
 *   join; recomputed in the same transaction as every write that can move it.
 * - `shop_post_comments`: one row per comment or reply. A reply's `parent_id` is always a thread
 *   root (one reply level, enforced by the service). A shopper's comment carries `customer_id` and
 *   the `author_name` it was posted under; the shop's reply carries `author_user_id` (the member, no
 *   foreign key like every actor column) and `is_shop_reply`. `likes_count` / `dislikes_count` are
 *   denormalized from the votes, kept in the vote's transaction.
 * - `shop_post_comment_votes`: like (`1`) / dislike (`-1`), one per (comment, customer).
 *
 * Both tables are tenant-scoped with ENABLE + FORCE RLS; the post and parent references are
 * composite `(tenant_id, id)` foreign keys, so a comment can never point at another shop's post or
 * thread (Postgres checks foreign keys without RLS).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("shop_posts", (table) => {
            table.boolean("comments_enabled").notNullable().defaultTo(true);
            table.integer("comments_count").notNullable().defaultTo(0);
        });
        this.schema.raw(`ALTER TABLE "shop_posts" ADD CONSTRAINT "shop_posts_comments_count_check" CHECK (comments_count >= 0)`);

        this.schema.createTable("shop_post_comments", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("post_id").unsigned().notNullable();
            table.bigInteger("parent_id").unsigned().nullable();
            table.bigInteger("customer_id").unsigned().nullable().references("id").inTable("customers").onDelete("SET NULL");
            table.bigInteger("author_user_id").unsigned().nullable();
            table.string("author_name", 100).notNullable();
            table.boolean("is_shop_reply").notNullable().defaultTo(false);
            table.text("body").notNullable();
            table.string("status", 16).notNullable().defaultTo("pending");
            table.integer("likes_count").notNullable().defaultTo(0);
            table.integer("dislikes_count").notNullable().defaultTo(0);
            table.timestamp("edited_at", { useTz: true }).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "id"], { indexName: "shop_post_comments_tenant_id_unique" });
            table
                .foreign(["tenant_id", "post_id"], "shop_post_comments_post_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_posts")
                .onDelete("CASCADE");
            table.index(["tenant_id", "post_id", "status", "created_at"], "shop_post_comments_post_status_idx");
            table.index(["tenant_id", "status", "created_at"], "shop_post_comments_status_idx");
            table.index(["parent_id"], "shop_post_comments_parent_idx");
            table.index(["customer_id"], "shop_post_comments_customer_idx");
        });
        this.schema.raw(
            `ALTER TABLE "shop_post_comments" ADD CONSTRAINT "shop_post_comments_parent_fk"
             FOREIGN KEY ("tenant_id", "parent_id") REFERENCES "shop_post_comments" ("tenant_id", "id") ON DELETE CASCADE`,
        );
        this.schema.raw(
            `ALTER TABLE "shop_post_comments" ADD CONSTRAINT "shop_post_comments_status_check" CHECK (status IN ('pending', 'approved', 'rejected', 'spam'))`,
        );
        this.schema.raw(
            `ALTER TABLE "shop_post_comments" ADD CONSTRAINT "shop_post_comments_author_check" CHECK (is_shop_reply = (author_user_id IS NOT NULL))`,
        );
        this.schema.raw(
            `ALTER TABLE "shop_post_comments" ADD CONSTRAINT "shop_post_comments_not_self" CHECK (parent_id IS NULL OR parent_id <> id)`,
        );
        this.schema.raw(
            `ALTER TABLE "shop_post_comments" ADD CONSTRAINT "shop_post_comments_vote_counts_check" CHECK (likes_count >= 0 AND dislikes_count >= 0)`,
        );
        this.schema.raw(`ALTER TABLE "shop_post_comments" ALTER COLUMN tenant_id SET DEFAULT ${TENANT_DEFAULT}`);
        this.schema.raw(`ALTER TABLE "shop_post_comments" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "shop_post_comments" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(
            `CREATE POLICY "tenant_isolation" ON "shop_post_comments" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`,
        );

        this.schema.createTable("shop_post_comment_votes", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("comment_id").unsigned().notNullable();
            table.bigInteger("customer_id").unsigned().notNullable().references("id").inTable("customers").onDelete("CASCADE");
            table.smallint("value").notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["comment_id", "customer_id"], { indexName: "shop_post_comment_votes_comment_customer_unique" });
            table.index(["customer_id"], "shop_post_comment_votes_customer_idx");
            table
                .foreign(["tenant_id", "comment_id"], "shop_post_comment_votes_comment_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_post_comments")
                .onDelete("CASCADE");
        });
        this.schema.raw(
            `ALTER TABLE "shop_post_comment_votes" ADD CONSTRAINT "shop_post_comment_votes_value_check" CHECK (value IN (-1, 1))`,
        );
        this.schema.raw(`ALTER TABLE "shop_post_comment_votes" ALTER COLUMN tenant_id SET DEFAULT ${TENANT_DEFAULT}`);
        this.schema.raw(`ALTER TABLE "shop_post_comment_votes" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "shop_post_comment_votes" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(
            `CREATE POLICY "tenant_isolation" ON "shop_post_comment_votes" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`,
        );
    }

    async down() {
        this.schema.dropTable("shop_post_comment_votes");
        this.schema.dropTable("shop_post_comments");
        this.schema.raw(`ALTER TABLE "shop_posts" DROP CONSTRAINT IF EXISTS "shop_posts_comments_count_check"`);
        this.schema.alterTable("shop_posts", (table) => {
            table.dropColumn("comments_enabled");
            table.dropColumn("comments_count");
        });
    }
}
