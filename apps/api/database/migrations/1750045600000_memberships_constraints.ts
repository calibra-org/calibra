import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Locks the membership shape in (`docs/multi-workspace.md` §3.5, migration 7 of the cutover), once the
 * conversion has linked every staff row.
 *
 * 1. One membership row per (shop, account), forever: `users_tenant_account_unique` is not partial on
 *    `deleted_at`, so re-joining reactivates the removed row and keeps its history.
 * 2. `role = 'customer'` exactly when there is no account.
 * 3. Staff rows carry no credentials (email, phone and password live on the account); shoppers keep a
 *    required hash and a contact. A shopper and a staff member may therefore share an email or phone
 *    in one shop.
 * 4. `users.is_shop_owner` is dropped: the role says who owns the shop.
 * 5. `users_remember_deleted_admin` now fires for every member role and reads the email and name from
 *    the account (the membership row has none).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(
            `CREATE UNIQUE INDEX users_tenant_account_unique ON users (tenant_id, account_id) WHERE account_id IS NOT NULL`,
        );
        this.schema.raw(
            `ALTER TABLE users ADD CONSTRAINT users_member_account_check CHECK ((role = 'customer') = (account_id IS NULL))`,
        );
        this.schema.raw(`
            ALTER TABLE users ADD CONSTRAINT users_credentials_check CHECK (
                (role = 'customer' AND password_hash IS NOT NULL AND (email IS NOT NULL OR phone IS NOT NULL))
                OR (role <> 'customer' AND email IS NULL AND phone IS NULL AND password_hash IS NULL)
            )
        `);
        this.schema.raw(`ALTER TABLE users DROP COLUMN IF EXISTS is_shop_owner`);

        this.schema.raw(`
            CREATE OR REPLACE FUNCTION remember_deleted_admin() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                INSERT INTO deleted_admins (user_id, tenant_id, email, phone, display_name, deleted_at)
                SELECT OLD.id, OLD.tenant_id, coalesce(OLD.email, a.email), coalesce(OLD.phone, a.phone),
                       coalesce(OLD.display_name, a.display_name), now()
                FROM (SELECT 1) AS one
                LEFT JOIN accounts a ON a.id = OLD.account_id
                ON CONFLICT (user_id) DO NOTHING;
                RETURN OLD;
            END;
            $$
        `);
        this.schema.raw(`DROP TRIGGER IF EXISTS users_remember_deleted_admin ON users`);
        this.schema.raw(`
            CREATE TRIGGER users_remember_deleted_admin AFTER DELETE ON users
            FOR EACH ROW WHEN (OLD.role <> 'customer') EXECUTE FUNCTION remember_deleted_admin()
        `);
    }

    async down() {
        this.schema.raw(`DROP TRIGGER IF EXISTS users_remember_deleted_admin ON users`);
        this.schema.raw(`
            CREATE OR REPLACE FUNCTION remember_deleted_admin() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                INSERT INTO deleted_admins (user_id, tenant_id, email, phone, display_name, deleted_at)
                VALUES (OLD.id, OLD.tenant_id, OLD.email, OLD.phone, OLD.display_name, now())
                ON CONFLICT (user_id) DO NOTHING;
                RETURN OLD;
            END;
            $$
        `);
        this.schema.raw(`
            CREATE TRIGGER users_remember_deleted_admin AFTER DELETE ON users
            FOR EACH ROW WHEN (OLD.role = 'admin') EXECUTE FUNCTION remember_deleted_admin()
        `);
        this.schema.raw(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_shop_owner boolean NOT NULL DEFAULT false`);
        this.schema.raw(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_credentials_check`);
        this.schema.raw(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_member_account_check`);
        this.schema.raw(`DROP INDEX IF EXISTS users_tenant_account_unique`);
    }
}
