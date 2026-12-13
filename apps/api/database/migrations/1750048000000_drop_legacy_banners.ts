import { BaseSchema } from "@adonisjs/lucid/schema";
import { canonicalJson } from "@raayti/composer";
import { createHash } from "node:crypto";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Shop banners are slides of the storefront design, so the merchandising banner tables go:
 * `banner_translations` and `banners` are dropped.
 *
 * Banner sections of stored Composer designs (drafts and published versions) could carry a
 * `settings.source = { legacy_placement }` that pointed at those tables. It is removed from every
 * section, and each rewritten document's hash is recomputed the way `documentHash` does, so a
 * draft that equalled its published version still does and a later republish of the same content
 * stays a no-op. Content page documents never carried it.
 *
 * `down` recreates both tables empty (their last shape: structured `link`, boundary and media
 * indexes, FORCE RLS); the removed `source` values are not restored.
 */
const hash = (document: unknown): string => createHash("sha256").update(canonicalJson(document), "utf8").digest("hex");

/** `document` without a `legacy_placement` source on any section; `null` when there was none. */
function withoutLegacySource(document: unknown): unknown {
    let changed = false;
    const walk = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(walk);
        if (value === null || typeof value !== "object") return value;
        const out: Record<string, unknown> = {};
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
            const legacy = key === "source" && child !== null && typeof child === "object" && "legacy_placement" in child;
            if (legacy) {
                changed = true;
                continue;
            }
            out[key] = walk(child);
        }
        return out;
    };
    const next = walk(document);
    return changed ? next : null;
}

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            for (const [table, column, hashColumn] of [
                ["storefront_designs", "draft", "draft_hash"],
                ["storefront_design_versions", "document", "document_hash"],
            ] as const) {
                const rows = (await db
                    .from(table)
                    .whereRaw(`jsonb_path_exists(${column}, '$.**.legacy_placement')`)
                    .select("id", `${column} as document`)) as Array<{ id: number | string; document: unknown }>;
                for (const row of rows) {
                    const document = withoutLegacySource(row.document);
                    if (document === null) continue;
                    await db
                        .from(table)
                        .where("id", row.id)
                        .update({ [column]: JSON.stringify(document), [hashColumn]: hash(document) });
                }
            }
        });
        this.schema.dropTableIfExists("banner_translations");
        this.schema.dropTableIfExists("banners");
    }

    async down() {
        this.schema.createTable("banners", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("placement", 40).notNullable();
            table.integer("position").notNullable().defaultTo(0);
            table.boolean("is_active").notNullable().defaultTo(true);
            table.bigInteger("desktop_media_id").unsigned().nullable().references("id").inTable("media").onDelete("SET NULL");
            table.bigInteger("mobile_media_id").unsigned().nullable().references("id").inTable("media").onDelete("SET NULL");
            table.string("link_url", 2048).nullable();
            table.jsonb("link").nullable();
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
        this.schema.raw("CREATE INDEX banners_starts_at_idx ON banners (starts_at) WHERE starts_at IS NOT NULL");
        this.schema.raw("CREATE INDEX banners_ends_at_idx ON banners (ends_at) WHERE ends_at IS NOT NULL");
        this.schema.raw(
            "CREATE INDEX banners_desktop_media_id_idx ON banners (desktop_media_id) WHERE desktop_media_id IS NOT NULL",
        );
        this.schema.raw(
            "CREATE INDEX banners_mobile_media_id_idx ON banners (mobile_media_id) WHERE mobile_media_id IS NOT NULL",
        );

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
}
