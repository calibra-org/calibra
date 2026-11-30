import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Merchandising banners — the shop's own curated artwork, grouped into named placements
 * (`home_hero`, `home_promo`, …). Both tables are tenant-scoped with FORCE RLS like every per-shop
 * table.
 *
 * - `banners` — one row per banner. `placement` is a free string validated by the app's placement
 *   registry (`#services/merchandising/placements`), so a new placement is a code change only, no
 *   migration. `position` is the drag-and-drop rank inside the placement (contiguous `0..n-1`,
 *   written by `#services/reorder_service`). The desktop artwork is required by the API; the mobile
 *   artwork is optional (a different aspect ratio, shown below the placement's breakpoint). Both
 *   media FKs are `SET NULL`, so deleting a library image never fails on a banner — the storefront
 *   skips a banner whose desktop artwork is gone and the admin flags it. `starts_at` / `ends_at`
 *   bound an optional schedule window (`ends_at` exclusive).
 * - `banner_translations` — per-locale alt text (required for a meaningful image) plus the optional
 *   overlay copy (title, subtitle, CTA label). Many banners are pure artwork and leave those empty.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("banners", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("placement", 40).notNullable();
            table.integer("position").notNullable().defaultTo(0);
            table.boolean("is_active").notNullable().defaultTo(true);
            table.bigInteger("desktop_media_id").unsigned().nullable().references("id").inTable("media").onDelete("SET NULL");
            table.bigInteger("mobile_media_id").unsigned().nullable().references("id").inTable("media").onDelete("SET NULL");
            table.string("link_url", 2048).nullable();
            table.timestamp("starts_at", { useTz: true }).nullable();
            table.timestamp("ends_at", { useTz: true }).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.index(["tenant_id", "placement", "position"], "banners_tenant_placement_position_idx");
        });
        this.schema.raw(
            `ALTER TABLE "banners" ADD CONSTRAINT "banners_window_check" CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)`,
        );
        this.schema.raw(`ALTER TABLE "banners" ADD CONSTRAINT "banners_position_check" CHECK (position >= 0)`);

        this.schema.createTable("banner_translations", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("banner_id").unsigned().notNullable().references("id").inTable("banners").onDelete("CASCADE");
            table.string("locale", 8).notNullable();
            table.string("alt", 200).notNullable().defaultTo("");
            table.string("title", 120).nullable();
            table.string("subtitle", 200).nullable();
            table.string("cta_label", 40).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["banner_id", "locale"], { indexName: "banner_translations_banner_locale_unique" });
        });

        for (const table of ["banners", "banner_translations"]) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.dropTable("banner_translations");
        this.schema.dropTable("banners");
    }
}
