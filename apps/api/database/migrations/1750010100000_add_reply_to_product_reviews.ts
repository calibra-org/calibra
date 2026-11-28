import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * One public shop reply per review (WooCommerce-style "reply as the store"). A review has at most
 * one reply, so columns on the review row beat a side table: no join on the hot public list, and
 * the row's existing tenant RLS policy covers the reply. `reply_author_user_id` keeps who wrote it
 * for the admin audit trail and is nulled if that staff account is removed.
 */
export default class extends BaseSchema {
    protected tableName = "product_reviews";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.text("reply_body").nullable();
            table.bigInteger("reply_author_user_id").unsigned().nullable().references("id").inTable("users").onDelete("SET NULL");
            table.timestamp("replied_at", { useTz: true }).nullable();
        });
    }

    async down() {
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumn("replied_at");
            table.dropColumn("reply_author_user_id");
            table.dropColumn("reply_body");
        });
    }
}
