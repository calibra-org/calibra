import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Console operators get a profile photo (`platform_users.avatar`, the same `StoredAvatar` shape as
 * `accounts.avatar`: WebP renditions in object storage under `operators/{id}/avatar/`). Shops see it
 * beside the operator's name on support tickets; it is never sent with an email.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("platform_users", (table) => {
            table.jsonb("avatar").nullable();
        });
    }

    async down() {
        this.schema.alterTable("platform_users", (table) => {
            table.dropColumn("avatar");
        });
    }
}
