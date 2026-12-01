import { BaseSchema } from "@adonisjs/lucid/schema";
import { type EntityKind, LINK_VERSION, type LinkValue, parseLinkInput } from "@calibra/links";

/** Where a pasted slug of each kind is looked up (`<table>.<slug column>` → `<id column>`). */
/** Kinds with a slug table at this migration's point in history (`shop_page` came later). */
const SLUG_TABLES: Partial<Record<EntityKind, { table: string; id: string }>> = {
    product: { table: "product_translations", id: "product_id" },
    category: { table: "product_category_translations", id: "category_id" },
    brand: { table: "product_brand_translations", id: "brand_id" },
    tag: { table: "product_tag_translations", id: "tag_id" },
    collection: { table: "collections", id: "id" },
};

/**
 * Structured banner links. Merchandising banners stored their link as a raw string (`/category/253`,
 * `/deals`, `https://…`); the storefront now resolves a structured link (`@calibra/links`) to the
 * target's current localized URL, so a renamed category never breaks a banner and a deleted one
 * drops the link instead of leading to a 404.
 *
 * 1. `banners.link jsonb` holds the structured link; `link_url` stays as the raw fallback (older
 *    code and the admin read it).
 * 2. Every existing `link_url` is parsed into one: id paths map directly, slug paths are looked up
 *    in the banner's own shop (`/category/phones` → that shop's category), anything else becomes a
 *    `path` (internal) or `url` (external) link. Unsafe values are left without a link.
 *
 * Composer designs need no rewrite: their links are read through the same parser on every load and
 * saved structured on the next edit (published versions stay byte-identical, so their hashes hold).
 * Idempotent: rows that already have `link` are skipped. `down` drops the column.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw("ALTER TABLE banners ADD COLUMN IF NOT EXISTS link jsonb");
        this.defer(async (db) => {
            const rows = (await db
                .from("banners")
                .whereNotNull("link_url")
                .whereNull("link")
                .select("id", "tenant_id", "link_url")) as Array<{ id: number; tenant_id: number; link_url: string }>;
            for (const row of rows) {
                const parsed = parseLinkInput(row.link_url);
                if (parsed.type === "invalid") continue;
                let link: LinkValue = parsed.link;
                const spec = parsed.type === "lookup" ? SLUG_TABLES[parsed.lookup] : undefined;
                if (parsed.type === "lookup" && spec) {
                    const found = (await db
                        .from(spec.table)
                        .where("tenant_id", row.tenant_id)
                        .where("slug", parsed.slug)
                        .select(spec.id)
                        .first()) as Record<string, number | string> | null;
                    if (found) link = { v: LINK_VERSION, kind: parsed.lookup, id: Number(found[spec.id]) } as LinkValue;
                }
                await db
                    .from("banners")
                    .where("id", row.id)
                    .update({ link: JSON.stringify(link) });
            }
        });
    }

    async down() {
        this.schema.raw("ALTER TABLE banners DROP COLUMN IF EXISTS link");
    }
}
