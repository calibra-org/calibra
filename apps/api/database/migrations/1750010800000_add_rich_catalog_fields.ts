import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Richer catalog content a real shop shows on its product page:
 *
 * - `product_reviews.title / pros / cons / recommended / likes_count / dislikes_count` — a review's
 *   headline, its strengths and weaknesses lists, the reviewer's "I recommend it" answer, and how
 *   many shoppers found it helpful or not.
 * - `product_translations.key_features` (JSON array of short strings, per locale) — the "key
 *   features" bullets shown next to the gallery; `warranty` — the warranty line (per locale).
 * - `product_custom_attributes.group_name` — the specification group a row belongs to ("Display",
 *   "Battery", …), so long spec tables render in sections.
 *
 * Colour swatches need no column: a term's hex lives in `product_attribute_terms.attributes.color_hex`.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("product_reviews", (table) => {
            table.string("title", 255).nullable();
            table.jsonb("pros").notNullable().defaultTo("[]");
            table.jsonb("cons").notNullable().defaultTo("[]");
            table.boolean("recommended").nullable();
            table.integer("likes_count").notNullable().defaultTo(0);
            table.integer("dislikes_count").notNullable().defaultTo(0);
        });
        this.schema.alterTable("product_translations", (table) => {
            table.jsonb("key_features").nullable();
            table.text("warranty").nullable();
        });
        this.schema.alterTable("product_custom_attributes", (table) => {
            table.string("group_name", 200).nullable();
        });
    }

    async down() {
        this.schema.alterTable("product_custom_attributes", (table) => {
            table.dropColumn("group_name");
        });
        this.schema.alterTable("product_translations", (table) => {
            table.dropColumn("key_features");
            table.dropColumn("warranty");
        });
        this.schema.alterTable("product_reviews", (table) => {
            table.dropColumn("title");
            table.dropColumn("pros");
            table.dropColumn("cons");
            table.dropColumn("recommended");
            table.dropColumn("likes_count");
            table.dropColumn("dislikes_count");
        });
    }
}
