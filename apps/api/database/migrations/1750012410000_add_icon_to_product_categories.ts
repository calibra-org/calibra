import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * A merchant-picked lucide icon per category (kebab-case name, e.g. `smartphone`, `gamepad-2`),
 * shown by the storefront menus and category tiles. Nullable: no icon means the storefront falls
 * back to a name-based default. Names are validated on write, not in the database, so a lucide
 * upgrade never needs a migration.
 */
export default class extends BaseSchema {
    protected tableName = "product_categories";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.string("icon", 64).nullable();
        });
    }

    async down() {
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumn("icon");
        });
    }
}
