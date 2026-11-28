import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * In-app notifications for shop staff (the admin topbar bell). One row per recipient admin: a shop
 * has a handful of staff, so fanning out on write keeps read state, unread counts and "mark all
 * read" to plain per-user queries with no join table.
 *
 * Copy is stored as i18n keys + params (rendered in the reader's locale at read time), with an
 * optional entity reference (`order` / `product` / `review` / `product_import` / `product_export`)
 * the panel deep-links to. `dedupe_key` collapses repeats (a product crossing its low-stock
 * threshold again) while an earlier one is still unread. Tenant-scoped with FORCE RLS like every
 * per-shop table.
 */
export default class extends BaseSchema {
    protected tableName = "admin_notifications";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
            table.string("type", 48).notNullable();
            table.string("title_key", 120).notNullable();
            table.string("body_key", 120).nullable();
            table.jsonb("params").notNullable().defaultTo("{}");
            table.string("entity_kind", 32).nullable();
            table.bigInteger("entity_id").nullable();
            table.string("dedupe_key", 160).nullable();
            table.timestamp("read_at", { useTz: true }).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());

            table.index(["user_id", "created_at"], "admin_notifications_user_created_idx");
            table.index(["tenant_id"], "admin_notifications_tenant_id_idx");
        });

        this.schema.raw(
            `CREATE INDEX "admin_notifications_user_unread_idx" ON "${this.tableName}" (user_id) WHERE read_at IS NULL`,
        );
        this.schema.raw(
            `CREATE UNIQUE INDEX "admin_notifications_user_dedupe_unread_unique" ON "${this.tableName}" (user_id, dedupe_key) WHERE read_at IS NULL AND dedupe_key IS NOT NULL`,
        );
        this.schema.raw(
            `ALTER TABLE "${this.tableName}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE "${this.tableName}" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "${this.tableName}" FORCE ROW LEVEL SECURITY`);
        const predicate = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${this.tableName}" USING (${predicate}) WITH CHECK (${predicate})`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
