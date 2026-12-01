import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Profile photo for a user (today only shop owners set one, from the admin Profile page).
 *
 * `avatar` holds the stored renditions as `{ url, variants: { "64" | "128" | "256": { url, width,
 * height } } }`, where `url` is the 256px rendition. The objects live in the media bucket under
 * `tenants/{tenantId}/media/avatars/{userId}/…` (`#services/avatar_storage`), never on the server
 * disk; `null` means "no photo" and the panels fall back to initials. The column rides the existing
 * `users` RLS policy, so no new policy is needed.
 */
export default class extends BaseSchema {
    protected tableName = "users";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.jsonb("avatar").nullable();
        });
    }

    async down() {
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumn("avatar");
        });
    }
}
