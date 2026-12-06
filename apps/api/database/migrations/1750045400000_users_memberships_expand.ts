import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * `users` becomes the membership row (`docs/multi-workspace.md` §3.5, migration 5 of the cutover).
 * Nothing is live, so this ships with `1750045500000` (the conversion) and `1750045600000` (the final
 * constraints) in one release; there is no expand/contract window.
 *
 * 1. `users.account_id` links a staff row to its global account (`RESTRICT`: an account with
 *    memberships is never deleted underneath them).
 * 2. `users.invited_by_user_id`: the membership that invited this one (FK-less actor column, like the
 *    other actor columns since `1750020000000`).
 * 3. The owners-only pin goes: the `users_sync_shop_owner` trigger, its function and
 *    `users_admin_is_owner_check`. The role vocabulary widens to `customer | owner | admin | staff`.
 * 4. `users_contact_check` is dropped and `password_hash` becomes nullable: from the conversion on, a
 *    membership row carries no email, phone or password. `1750045600000` adds the final checks.
 * 5. Customers are unlinked from staff rows, as `1750020000000` did: a customer linked to an owner's
 *    row would let a shop's customer actions (impersonate, delete, convert, merge, reset) reach it.
 *
 * `down` restores the old shape only when no row uses the new roles; after the conversion the way back
 * is the pre-cutover snapshot (RUNBOOK).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`ALTER TABLE users ADD COLUMN account_id bigint NULL REFERENCES accounts(id) ON DELETE RESTRICT`);
        this.schema.raw(`ALTER TABLE users ADD COLUMN invited_by_user_id bigint NULL`);
        this.schema.raw(`CREATE INDEX users_account_id_idx ON users (account_id) WHERE account_id IS NOT NULL`);

        this.schema.raw(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_admin_is_owner_check`);
        this.schema.raw(`DROP TRIGGER IF EXISTS users_sync_shop_owner ON users`);
        this.schema.raw(`DROP FUNCTION IF EXISTS sync_shop_owner()`);
        this.schema.raw(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check`);
        this.schema.raw(
            `ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('customer', 'owner', 'admin', 'staff'))`,
        );

        this.schema.raw(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_contact_check`);
        this.schema.raw(`ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL`);

        this.schema.raw(`
            UPDATE customers SET user_id = NULL, updated_at = now()
            WHERE user_id IN (SELECT id FROM users WHERE role <> 'customer')
        `);
    }

    async down() {
        this.schema.raw(`ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL`);
        this.schema.raw(`ALTER TABLE users ADD CONSTRAINT users_contact_check CHECK (email IS NOT NULL OR phone IS NOT NULL)`);
        this.schema.raw(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check`);
        this.schema.raw(`ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('customer', 'admin'))`);
        this.schema.raw(`
            CREATE OR REPLACE FUNCTION sync_shop_owner() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                NEW.is_shop_owner := (NEW.role = 'admin');
                RETURN NEW;
            END;
            $$
        `);
        this.schema.raw(`
            CREATE TRIGGER users_sync_shop_owner BEFORE INSERT OR UPDATE OF role, is_shop_owner ON users
            FOR EACH ROW EXECUTE FUNCTION sync_shop_owner()
        `);
        this.schema.raw(`ALTER TABLE users ADD CONSTRAINT users_admin_is_owner_check CHECK (is_shop_owner = (role = 'admin'))`);
        this.schema.raw(`DROP INDEX IF EXISTS users_account_id_idx`);
        this.schema.raw(`ALTER TABLE users DROP COLUMN IF EXISTS invited_by_user_id`);
        this.schema.raw(`ALTER TABLE users DROP COLUMN IF EXISTS account_id`);
    }
}
