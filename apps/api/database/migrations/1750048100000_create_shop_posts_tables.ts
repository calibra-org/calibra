import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

const TABLES = [
    "shop_post_categories",
    "shop_post_category_translations",
    "shop_post_category_slugs",
    "shop_post_tags",
    "shop_post_tag_translations",
    "shop_posts",
    "shop_post_translations",
    "shop_post_slugs",
    "shop_post_versions",
    "shop_post_category_links",
    "shop_post_tag_links",
] as const;

const TRANSLATION_TABLES = ["shop_post_category_translations", "shop_post_tag_translations", "shop_post_translations"] as const;

/**
 * Posts «نوشته‌ها»: the shop's blog. Same mechanics as Pages (`1750032000000` +
 * `1750033000000`): every table is tenant-scoped with ENABLE + FORCE RLS and the `tenant_isolation`
 * policy, and Postgres checks foreign keys without RLS, so every child (and every pointer between
 * post tables) references its parent through `(tenant_id, …)` and can never attach another shop's
 * row. Actor columns (`created_by`, `updated_by`, `scheduled_by`, `published_by`, `author_user_id`)
 * carry no FK.
 *
 * - `shop_post_categories` (+ `_translations`, `_slugs`): a tree (`parent_id`, sibling `position`
 *   written only by drag-and-drop reorder); deleting a parent is refused until the service moved its
 *   children up. Old slugs stay in `_slugs` and redirect.
 * - `shop_post_tags` (+ `_translations`): flat; no slug history.
 * - `shop_posts`: the current slug, `visible`, the body's private draft (a `PostDocument`) with its
 *   revision and hash, the live version pointer, a scheduled publish, pins, soft trash, and the live
 *   version's reading time and word count.
 * - `shop_post_translations`: the draft title (written only by the draft autosave; the live title is
 *   on the version), excerpt and SEO per locale (`fa` always exists).
 * - `shop_post_slugs`: every slug a post has had, the current one included, unique per tenant.
 * - `shop_post_versions`: append-only published bodies with their titles, numbered per post.
 * - `shop_post_category_links` / `shop_post_tag_links`: taxonomy membership (live meta, not versioned).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("shop_post_categories", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("parent_id").unsigned().nullable();
            table.string("slug", 160).notNullable();
            table.integer("position").notNullable().defaultTo(0);
            table.bigInteger("cover_media_id").unsigned().nullable().references("id").inTable("media").onDelete("SET NULL");
            table.boolean("noindex").notNullable().defaultTo(false);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "slug"], { indexName: "shop_post_categories_tenant_slug_unique" });
            table.unique(["tenant_id", "id"], { indexName: "shop_post_categories_tenant_id_unique" });
            table.index(["tenant_id", "parent_id", "position"], "shop_post_categories_tenant_parent_position_idx");
        });
        this.schema.raw(
            `ALTER TABLE "shop_post_categories" ADD CONSTRAINT "shop_post_categories_parent_fk"
             FOREIGN KEY ("tenant_id", "parent_id") REFERENCES "shop_post_categories" ("tenant_id", "id") ON DELETE RESTRICT`,
        );
        this.schema.raw(
            `ALTER TABLE "shop_post_categories" ADD CONSTRAINT "shop_post_categories_position_check" CHECK (position >= 0)`,
        );
        this.schema.raw(
            `ALTER TABLE "shop_post_categories" ADD CONSTRAINT "shop_post_categories_not_own_parent" CHECK (parent_id IS NULL OR parent_id <> id)`,
        );

        this.schema.createTable("shop_post_category_translations", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("category_id").unsigned().notNullable();
            table.string("locale", 5).notNullable();
            table.string("name", 80).notNullable();
            table.string("description", 500).nullable();
            table.string("seo_title", 120).nullable();
            table.string("seo_description", 320).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["category_id", "locale"], { indexName: "shop_post_category_translations_category_locale_unique" });
            table
                .foreign(["tenant_id", "category_id"], "shop_post_category_translations_category_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_post_categories")
                .onDelete("CASCADE");
        });

        this.schema.createTable("shop_post_category_slugs", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("category_id").unsigned().notNullable();
            table.string("slug", 160).notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "slug"], { indexName: "shop_post_category_slugs_tenant_slug_unique" });
            table.index(["category_id"], "shop_post_category_slugs_category_idx");
            table
                .foreign(["tenant_id", "category_id"], "shop_post_category_slugs_category_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_post_categories")
                .onDelete("CASCADE");
        });

        this.schema.createTable("shop_post_tags", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("slug", 160).notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "slug"], { indexName: "shop_post_tags_tenant_slug_unique" });
            table.unique(["tenant_id", "id"], { indexName: "shop_post_tags_tenant_id_unique" });
        });

        this.schema.createTable("shop_post_tag_translations", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("tag_id").unsigned().notNullable();
            table.string("locale", 5).notNullable();
            table.string("name", 60).notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tag_id", "locale"], { indexName: "shop_post_tag_translations_tag_locale_unique" });
            table
                .foreign(["tenant_id", "tag_id"], "shop_post_tag_translations_tag_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_post_tags")
                .onDelete("CASCADE");
        });

        this.schema.createTable("shop_posts", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("slug", 160).notNullable();
            table.boolean("visible").notNullable().defaultTo(false);
            table.bigInteger("author_user_id").unsigned().nullable();
            table.bigInteger("primary_category_id").unsigned().nullable();
            table.bigInteger("cover_media_id").unsigned().nullable().references("id").inTable("media").onDelete("SET NULL");
            table.bigInteger("og_image_id").unsigned().nullable().references("id").inTable("media").onDelete("SET NULL");
            table.boolean("noindex").notNullable().defaultTo(false);
            table.boolean("pinned").notNullable().defaultTo(false);
            table.integer("pin_position").nullable();
            table.jsonb("draft").notNullable();
            table.integer("draft_revision").notNullable().defaultTo(1);
            table.specificType("draft_hash", "char(64)").notNullable();
            table.timestamp("draft_saved_at", { useTz: true }).nullable();
            table.bigInteger("published_version_id").unsigned().nullable();
            table.timestamp("published_at", { useTz: true }).nullable();
            table.timestamp("content_updated_at", { useTz: true }).nullable();
            table.timestamp("scheduled_publish_at", { useTz: true }).nullable();
            table.jsonb("scheduled_document").nullable();
            table.bigInteger("scheduled_by").unsigned().nullable();
            table.smallint("reading_minutes").nullable();
            table.integer("word_count").nullable();
            table.timestamp("deleted_at", { useTz: true }).nullable();
            table.bigInteger("created_by").unsigned().nullable();
            table.bigInteger("updated_by").unsigned().nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "slug"], { indexName: "shop_posts_tenant_slug_unique" });
            table.unique(["tenant_id", "id"], { indexName: "shop_posts_tenant_id_unique" });
            table.index(["tenant_id", "deleted_at", "updated_at"], "shop_posts_tenant_list_idx");
        });
        this.schema.raw(
            `ALTER TABLE "shop_posts" ADD CONSTRAINT "shop_posts_primary_category_fk"
             FOREIGN KEY ("tenant_id", "primary_category_id") REFERENCES "shop_post_categories" ("tenant_id", "id")
             ON DELETE SET NULL ("primary_category_id")`,
        );
        this.schema.raw(
            `ALTER TABLE "shop_posts" ADD CONSTRAINT "shop_posts_pin_position_check" CHECK (pin_position IS NULL OR pin_position >= 0)`,
        );
        this.schema.raw(
            `CREATE INDEX "shop_posts_public_list_idx" ON "shop_posts" ("tenant_id", "visible", "published_at" DESC)
             WHERE "deleted_at" IS NULL AND "published_version_id" IS NOT NULL`,
        );
        this.schema.raw(
            `CREATE INDEX "shop_posts_pinned_idx" ON "shop_posts" ("tenant_id", "pinned", "pin_position") WHERE "pinned"`,
        );
        this.schema.raw(
            `CREATE INDEX "shop_posts_scheduled_idx" ON "shop_posts" ("scheduled_publish_at") WHERE "scheduled_publish_at" IS NOT NULL`,
        );

        this.schema.createTable("shop_post_translations", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("post_id").unsigned().notNullable();
            table.string("locale", 5).notNullable();
            table.string("title", 160).notNullable();
            table.string("excerpt", 320).nullable();
            table.string("seo_title", 120).nullable();
            table.string("seo_description", 320).nullable();
            table.string("focus_keyword", 80).nullable();
            table.string("cover_alt", 200).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["post_id", "locale"], { indexName: "shop_post_translations_post_locale_unique" });
            table
                .foreign(["tenant_id", "post_id"], "shop_post_translations_post_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_posts")
                .onDelete("CASCADE");
        });

        this.schema.createTable("shop_post_slugs", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("post_id").unsigned().notNullable();
            table.string("slug", 160).notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "slug"], { indexName: "shop_post_slugs_tenant_slug_unique" });
            table.index(["post_id"], "shop_post_slugs_post_idx");
            table
                .foreign(["tenant_id", "post_id"], "shop_post_slugs_post_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_posts")
                .onDelete("CASCADE");
        });

        this.schema.createTable("shop_post_versions", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("post_id").unsigned().notNullable();
            table.integer("number").notNullable();
            table.jsonb("document").notNullable();
            table.specificType("document_hash", "char(64)").notNullable();
            table.string("title_fa", 160).nullable();
            table.string("title_en", 160).nullable();
            table.string("author_name", 80).nullable();
            table.string("source", 16).notNullable().defaultTo("publish");
            table.bigInteger("restored_from_id").unsigned().nullable();
            table.string("note", 200).nullable();
            table.bigInteger("published_by").unsigned().nullable();
            table.boolean("has_en").notNullable().defaultTo(false);
            table.smallint("reading_minutes").notNullable().defaultTo(1);
            table.integer("word_count").notNullable().defaultTo(0);
            table.string("excerpt_auto_fa", 320).nullable();
            table.string("excerpt_auto_en", 320).nullable();
            table.specificType("product_ids", "bigint[]").notNullable().defaultTo(this.raw("'{}'::bigint[]"));
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["post_id", "number"], { indexName: "shop_post_versions_post_number_unique" });
            table.unique(["tenant_id", "post_id", "id"], { indexName: "shop_post_versions_tenant_post_id_unique" });
            table
                .foreign(["tenant_id", "post_id"], "shop_post_versions_post_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_posts")
                .onDelete("CASCADE");
        });
        this.schema.raw(
            `ALTER TABLE "shop_post_versions" ADD CONSTRAINT "shop_post_versions_source_check" CHECK (source IN ('publish', 'restore', 'schedule'))`,
        );
        this.schema.raw(`
            ALTER TABLE "shop_post_versions" ADD CONSTRAINT "shop_post_versions_restored_from_fk"
            FOREIGN KEY ("tenant_id", "post_id", "restored_from_id")
            REFERENCES "shop_post_versions" ("tenant_id", "post_id", "id")
            ON DELETE SET NULL ("restored_from_id")
        `);
        this.schema.raw(`
            ALTER TABLE "shop_posts" ADD CONSTRAINT "shop_posts_published_version_fk"
            FOREIGN KEY ("tenant_id", "id", "published_version_id")
            REFERENCES "shop_post_versions" ("tenant_id", "post_id", "id")
            ON DELETE SET NULL ("published_version_id")
        `);

        this.schema.createTable("shop_post_category_links", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("post_id").unsigned().notNullable();
            table.bigInteger("category_id").unsigned().notNullable();
            table.primary(["post_id", "category_id"], { constraintName: "shop_post_category_links_pkey" });
            table.index(["tenant_id", "category_id"], "shop_post_category_links_tenant_category_idx");
            table
                .foreign(["tenant_id", "post_id"], "shop_post_category_links_post_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_posts")
                .onDelete("CASCADE");
            table
                .foreign(["tenant_id", "category_id"], "shop_post_category_links_category_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_post_categories")
                .onDelete("CASCADE");
        });

        this.schema.createTable("shop_post_tag_links", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("post_id").unsigned().notNullable();
            table.bigInteger("tag_id").unsigned().notNullable();
            table.primary(["post_id", "tag_id"], { constraintName: "shop_post_tag_links_pkey" });
            table.index(["tenant_id", "tag_id"], "shop_post_tag_links_tenant_tag_idx");
            table
                .foreign(["tenant_id", "post_id"], "shop_post_tag_links_post_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_posts")
                .onDelete("CASCADE");
            table
                .foreign(["tenant_id", "tag_id"], "shop_post_tag_links_tag_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_post_tags")
                .onDelete("CASCADE");
        });

        for (const table of TRANSLATION_TABLES) {
            this.schema.raw(`ALTER TABLE "${table}" ADD CONSTRAINT "${table}_locale_check" CHECK (locale IN ('fa', 'en'))`);
        }

        for (const table of TABLES) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.raw(`ALTER TABLE "shop_posts" DROP CONSTRAINT "shop_posts_published_version_fk"`);
        this.schema.dropTable("shop_post_tag_links");
        this.schema.dropTable("shop_post_category_links");
        this.schema.dropTable("shop_post_versions");
        this.schema.dropTable("shop_post_slugs");
        this.schema.dropTable("shop_post_translations");
        this.schema.dropTable("shop_posts");
        this.schema.dropTable("shop_post_tag_translations");
        this.schema.dropTable("shop_post_tags");
        this.schema.dropTable("shop_post_category_slugs");
        this.schema.dropTable("shop_post_category_translations");
        this.schema.dropTable("shop_post_categories");
    }
}
