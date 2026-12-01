import { BaseSchema } from "@adonisjs/lucid/schema";
import { canonicalJson, upgradeDocument } from "@calibra/composer";
import { manifestFor } from "@calibra/composer/registry";
import { createHash } from "node:crypto";

/**
 * Composer design documents, schema 1 → 2: the footer became a site-wide region of the design
 * (`document.site`, edited once, rendered on every page). Every stored draft and published version
 * still on schema 1 gains the template's default site composition (= the hand-written footer), and
 * its hash is recomputed, so a draft that equalled its published version still does (no false
 * "unpublished changes"), and a later republish of the same content stays a no-op.
 *
 * Only the schema bump + `site` are written (`upgradeDocument`); nothing else in a document is
 * touched. Rows of a template without a manifest are left alone. Idempotent (schema-2 rows are
 * skipped). `down` strips `site` and restores schema 1 the same way.
 */
const hash = (document: unknown): string => createHash("sha256").update(canonicalJson(document), "utf8").digest("hex");

type Row = { id: number | string; template_key: string; document: unknown };

export default class extends BaseSchema {
    async up() {
        this.defer(async (db) => {
            const drafts = (await db
                .from("storefront_designs")
                .whereRaw("(draft->>'schema')::int = 1")
                .select("id", "template_key", "draft as document")) as Row[];
            for (const row of drafts) {
                const manifest = manifestFor(row.template_key);
                if (!manifest) continue;
                const document = upgradeDocument(row.document, manifest);
                await db
                    .from("storefront_designs")
                    .where("id", row.id)
                    .update({ draft: JSON.stringify(document), draft_hash: hash(document) });
            }
            const versions = (await db
                .from("storefront_design_versions")
                .whereRaw("(document->>'schema')::int = 1")
                .select("id", "template_key", "document")) as Row[];
            for (const row of versions) {
                const manifest = manifestFor(row.template_key);
                if (!manifest) continue;
                const document = upgradeDocument(row.document, manifest);
                await db
                    .from("storefront_design_versions")
                    .where("id", row.id)
                    .update({ document: JSON.stringify(document), document_hash: hash(document) });
            }
        });
    }

    async down() {
        this.defer(async (db) => {
            for (const [table, column, hashColumn] of [
                ["storefront_designs", "draft", "draft_hash"],
                ["storefront_design_versions", "document", "document_hash"],
            ] as const) {
                const rows = (await db
                    .from(table)
                    .whereRaw(`(${column}->>'schema')::int = 2`)
                    .select("id", `${column} as document`)) as Array<{ id: number | string; document: Record<string, unknown> }>;
                for (const row of rows) {
                    const { site: _site, ...rest } = row.document;
                    const document = { ...rest, schema: 1 };
                    await db
                        .from(table)
                        .where("id", row.id)
                        .update({ [column]: JSON.stringify(document), [hashColumn]: hash(document) });
                }
            }
        });
    }
}
