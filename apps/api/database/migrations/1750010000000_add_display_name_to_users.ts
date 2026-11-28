import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Staff need a name of their own: shop admins usually have no `customers` row, so the admin chrome
 * fell back to the email address. `display_name` is optional and only edited through the admin
 * profile endpoint; shoppers keep using their customer first/last name.
 */
export default class extends BaseSchema {
    protected tableName = "users";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.string("display_name", 120).nullable();
        });
    }

    async down() {
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumn("display_name");
        });
    }
}
