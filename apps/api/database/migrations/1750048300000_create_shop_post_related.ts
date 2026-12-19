import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Manual related posts: up to three posts an editor picked to show under a post, in drag-and-drop
 * order (`position`). Live meta like the taxonomy links, so not versioned. Both ends reference
 * `shop_posts` through `(tenant_id, id)` (Postgres checks foreign keys without RLS, so a pick can
 * never point at another shop's post) and cascade: deleting either post drops the pick. A post
 * never relates to itself. Tenant-scoped with ENABLE + FORCE RLS like every post table.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("shop_post_related", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("post_id").unsigned().notNullable();
            table.bigInteger("related_post_id").unsigned().notNullable();
            table.integer("position").notNullable().defaultTo(0);
            table.primary(["post_id", "related_post_id"], { constraintName: "shop_post_related_pkey" });
            table.index(["tenant_id", "related_post_id"], "shop_post_related_tenant_related_idx");
            table
                .foreign(["tenant_id", "post_id"], "shop_post_related_post_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_posts")
                .onDelete("CASCADE");
            table
                .foreign(["tenant_id", "related_post_id"], "shop_post_related_related_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_posts")
                .onDelete("CASCADE");
        });
        this.schema.raw(
            `ALTER TABLE "shop_post_related" ADD CONSTRAINT "shop_post_related_not_self" CHECK (post_id <> related_post_id)`,
        );
        this.schema.raw(
            `ALTER TABLE "shop_post_related" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE "shop_post_related" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "shop_post_related" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON "shop_post_related" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
    }

    async down() {
        this.schema.dropTable("shop_post_related");
    }
}
