import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Media library folders: the owner's own grouping of files (Banners, Product photos, Blog…).
 *
 * - `media_folders` (tenant-scoped, FORCE RLS): `name`, an optional `parent_id` (two levels at most,
 *   enforced by the API), and `position`, the drag-and-drop rank among siblings (contiguous `0..n-1`,
 *   written by `#services/reorder_service`). A subfolder references its parent through
 *   `(tenant_id, parent_id)`, so a folder can only ever sit under one of its own shop's folders;
 *   deleting a parent deletes its subfolders.
 * - `media.folder_id`: the one folder a file is filed in (`NULL` = «بدون پوشه»). Composite FK
 *   `(tenant_id, folder_id)` with `ON DELETE SET NULL (folder_id)`: deleting a folder unfiles its
 *   files and never deletes one, and a file can never be filed in another shop's folder.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("media_folders", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("parent_id").unsigned().nullable();
            table.string("name", 80).notNullable();
            table.integer("position").notNullable().defaultTo(0);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "id"], { indexName: "media_folders_tenant_id_unique" });
            table.index(["tenant_id", "parent_id", "position"], "media_folders_tenant_parent_position_idx");
        });
        this.schema.raw(
            `ALTER TABLE "media_folders" ADD CONSTRAINT "media_folders_parent_fk"
             FOREIGN KEY ("tenant_id", "parent_id") REFERENCES "media_folders" ("tenant_id", "id") ON DELETE CASCADE`,
        );
        this.schema.raw(`ALTER TABLE "media_folders" ADD CONSTRAINT "media_folders_position_check" CHECK (position >= 0)`);
        this.schema.raw(
            `ALTER TABLE "media_folders" ADD CONSTRAINT "media_folders_not_own_parent" CHECK (parent_id IS NULL OR parent_id <> id)`,
        );
        this.schema.raw(
            `ALTER TABLE "media_folders" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE "media_folders" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "media_folders" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON "media_folders" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);

        this.schema.alterTable("media", (table) => {
            table.bigInteger("folder_id").unsigned().nullable();
        });
        this.schema.raw(
            `ALTER TABLE "media" ADD CONSTRAINT "media_folder_fk"
             FOREIGN KEY ("tenant_id", "folder_id") REFERENCES "media_folders" ("tenant_id", "id") ON DELETE SET NULL ("folder_id")`,
        );
        this.schema.raw(`CREATE INDEX IF NOT EXISTS "media_tenant_folder_idx" ON "media" ("tenant_id", "folder_id")`);
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS "media_tenant_folder_idx"`);
        this.schema.raw(`ALTER TABLE "media" DROP CONSTRAINT IF EXISTS "media_folder_fk"`);
        this.schema.alterTable("media", (table) => {
            table.dropColumn("folder_id");
        });
        this.schema.dropTable("media_folders");
    }
}
