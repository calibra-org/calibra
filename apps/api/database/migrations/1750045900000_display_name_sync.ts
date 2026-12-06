import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Mirrors `accounts.display_name` onto every membership row of the account
 * (`docs/multi-workspace.md` §3.5), so the actor preloads, `deleted_admins` and the actor payloads
 * keep reading `users.display_name` without joining `accounts`. Email, phone, locale and avatar are
 * not mirrored.
 *
 * The update crosses tenants, so it must bypass RLS: the function is `SECURITY DEFINER`, owned by
 * the migrating role (`raayti_admin`, BYPASSRLS), with a pinned `search_path`. The runtime role has no
 * write grant on `accounts`, so in practice the trigger fires for `postgres_admin` writes; it still
 * works for any role that may update the column.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE OR REPLACE FUNCTION accounts_sync_display_name() RETURNS trigger
            LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
            BEGIN
                UPDATE users SET display_name = NEW.display_name
                WHERE account_id = NEW.id AND display_name IS DISTINCT FROM NEW.display_name;
                RETURN NEW;
            END;
            $$
        `);
        this.schema.raw(`REVOKE ALL ON FUNCTION accounts_sync_display_name() FROM PUBLIC`);
        this.schema.raw(`DROP TRIGGER IF EXISTS accounts_sync_display_name ON accounts`);
        this.schema.raw(`
            CREATE TRIGGER accounts_sync_display_name AFTER UPDATE OF display_name ON accounts
            FOR EACH ROW WHEN (OLD.display_name IS DISTINCT FROM NEW.display_name)
            EXECUTE FUNCTION accounts_sync_display_name()
        `);
    }

    async down() {
        this.schema.raw(`DROP TRIGGER IF EXISTS accounts_sync_display_name ON accounts`);
        this.schema.raw(`DROP FUNCTION IF EXISTS accounts_sync_display_name()`);
    }
}
