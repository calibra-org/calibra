import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Columns that record *who did something*. Their foreign keys to `users` are dropped so the row
 * keeps the actor's id after the account is deleted (it used to be `SET NULL`, `RESTRICT` or even
 * `CASCADE`), and the name behind that id lives on in `deleted_admins`.
 */
const ACTOR_COLUMNS: ReadonlyArray<readonly [table: string, column: string]> = [
    ["admin_audit_log", "actor_user_id"],
    ["customer_impersonation_events", "impersonator_user_id"],
    ["customer_marketing_consent_history", "actor_user_id"],
    ["customer_merge_history", "actor_user_id"],
    ["customer_notes", "author_user_id"],
    ["customer_status_history", "actor_user_id"],
    ["media", "uploaded_by_user_id"],
    ["order_documents", "issued_by_user_id"],
    ["order_notes", "author_user_id"],
    ["order_refunds", "refunded_by_user_id"],
    ["order_status_history", "changed_by_user_id"],
    ["payment_links", "created_by_user_id"],
    ["product_exports", "user_id"],
    ["product_imports", "rolled_back_by_user_id"],
    ["product_imports", "user_id"],
    ["product_reviews", "reply_author_user_id"],
    ["return_requests", "decided_by_user_id"],
    ["storefront_design_versions", "published_by"],
    ["storefront_designs", "draft_updated_by"],
    ["tenant_impersonation_events", "target_user_id"],
];

/**
 * Owners only. A shop's admin accounts are its owners (one or more); there are no staff, roles or
 * permissions any more.
 *
 * 1. `deleted_admins` keeps the email / name of every deleted admin account, filled by an
 *    `AFTER DELETE` trigger on `users`, so audit and history rows still name their actor.
 * 2. The actor columns above lose their foreign key to `users` (they keep the id; nothing cascades).
 * 3. A shop whose admins have no live owner gets its lowest-id live admin promoted first, so no shop
 *    is locked out.
 * 4. Every non-owner admin account is deleted. A shopper profile linked to one (`customers.user_id`,
 *    `RESTRICT`) is unlinked and kept, with its orders. Bearer tokens, reset/invite tokens, editor
 *    sessions, handoff tokens, notifications and saved views cascade away with the account.
 * 5. `user_permissions` is dropped.
 * 6. `users.is_shop_owner` is pinned to `role = 'admin'`: a trigger sets it on every write and a
 *    CHECK constraint guards it, so an admin is always an owner and a customer never is.
 * 7. `max_staff` is removed from every plan's limits, and the daily `staff` usage gauge becomes
 *    `owners` (same count: admin accounts).
 *
 * Every statement is idempotent (`IF EXISTS` / `IF NOT EXISTS` / `CREATE OR REPLACE`, deletes and
 * updates that match nothing on a second run). `down` restores the schema only: deleted accounts,
 * their grants and the plan staff caps are not recoverable, and it keeps `deleted_admins` (and its
 * names) so history stays readable across a rollback; `up` reuses it.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE IF NOT EXISTS deleted_admins (
                user_id bigint PRIMARY KEY,
                tenant_id bigint NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
                email citext NULL,
                phone varchar(32) NULL,
                display_name varchar(120) NULL,
                deleted_at timestamptz NOT NULL DEFAULT now()
            )
        `);
        this.schema.raw(`CREATE INDEX IF NOT EXISTS deleted_admins_tenant_id_idx ON deleted_admins (tenant_id)`);
        this.schema.raw(
            `ALTER TABLE deleted_admins ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE deleted_admins ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE deleted_admins FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`DROP POLICY IF EXISTS "tenant_isolation" ON deleted_admins`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON deleted_admins USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);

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
        this.schema.raw(`DROP TRIGGER IF EXISTS users_remember_deleted_admin ON users`);
        this.schema.raw(`
            CREATE TRIGGER users_remember_deleted_admin AFTER DELETE ON users
            FOR EACH ROW WHEN (OLD.role = 'admin') EXECUTE FUNCTION remember_deleted_admin()
        `);

        for (const [table, column] of ACTOR_COLUMNS) {
            this.schema.raw(`ALTER TABLE IF EXISTS "${table}" DROP CONSTRAINT IF EXISTS "${table}_${column}_foreign"`);
        }

        this.schema.raw(`
            UPDATE users SET is_shop_owner = true
            WHERE id IN (
                SELECT DISTINCT ON (u.tenant_id) u.id FROM users u
                WHERE u.role = 'admin' AND u.deleted_at IS NULL
                  AND NOT EXISTS (
                      SELECT 1 FROM users o
                      WHERE o.tenant_id = u.tenant_id AND o.role = 'admin' AND o.is_shop_owner AND o.deleted_at IS NULL
                  )
                ORDER BY u.tenant_id, u.id ASC
            )
        `);
        this.schema.raw(`
            UPDATE customers SET user_id = NULL, updated_at = now()
            WHERE user_id IN (SELECT id FROM users WHERE role = 'admin' AND NOT is_shop_owner)
        `);
        this.schema.raw(`DELETE FROM users WHERE role = 'admin' AND NOT is_shop_owner`);

        this.schema.raw(`DROP TABLE IF EXISTS user_permissions`);

        this.schema.raw(
            `UPDATE users SET is_shop_owner = (role = 'admin') WHERE is_shop_owner IS DISTINCT FROM (role = 'admin')`,
        );
        this.schema.raw(`
            CREATE OR REPLACE FUNCTION sync_shop_owner() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                NEW.is_shop_owner := (NEW.role = 'admin');
                RETURN NEW;
            END;
            $$
        `);
        this.schema.raw(`DROP TRIGGER IF EXISTS users_sync_shop_owner ON users`);
        this.schema.raw(`
            CREATE TRIGGER users_sync_shop_owner BEFORE INSERT OR UPDATE OF role, is_shop_owner ON users
            FOR EACH ROW EXECUTE FUNCTION sync_shop_owner()
        `);
        this.schema.raw(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_admin_is_owner_check`);
        this.schema.raw(`ALTER TABLE users ADD CONSTRAINT users_admin_is_owner_check CHECK (is_shop_owner = (role = 'admin'))`);

        this.schema.raw(
            `UPDATE plans SET limits = limits - 'max_staff', updated_at = now() WHERE jsonb_exists(limits, 'max_staff')`,
        );
        this.schema.raw(`
            UPDATE tenant_usage_daily s SET metric = 'owners'
            WHERE s.metric = 'staff'
              AND NOT EXISTS (
                  SELECT 1 FROM tenant_usage_daily o WHERE o.tenant_id = s.tenant_id AND o.day = s.day AND o.metric = 'owners'
              )
        `);
        this.schema.raw(`DELETE FROM tenant_usage_daily WHERE metric = 'staff'`);
    }

    async down() {
        this.schema.raw(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_admin_is_owner_check`);
        this.schema.raw(`DROP TRIGGER IF EXISTS users_sync_shop_owner ON users`);
        this.schema.raw(`DROP FUNCTION IF EXISTS sync_shop_owner()`);

        this.schema.raw(`
            CREATE TABLE IF NOT EXISTS user_permissions (
                id bigserial PRIMARY KEY,
                tenant_id bigint NOT NULL DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint
                    REFERENCES tenants(id) ON DELETE CASCADE,
                user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                permission varchar(48) NOT NULL,
                granted_by bigint NULL REFERENCES users(id) ON DELETE SET NULL,
                created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT user_permissions_user_permission_unique UNIQUE (user_id, permission)
            )
        `);
        this.schema.raw(`ALTER TABLE user_permissions ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE user_permissions FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`DROP POLICY IF EXISTS "tenant_isolation" ON user_permissions`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON user_permissions USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);

        /** Re-added `NOT VALID`: rows whose actor was deleted keep an id with no user behind it. */
        for (const [table, column] of ACTOR_COLUMNS) {
            this.schema.raw(`ALTER TABLE IF EXISTS "${table}" DROP CONSTRAINT IF EXISTS "${table}_${column}_foreign"`);
            this.schema.raw(
                `ALTER TABLE IF EXISTS "${table}" ADD CONSTRAINT "${table}_${column}_foreign" FOREIGN KEY ("${column}") REFERENCES users(id) ON DELETE SET NULL NOT VALID`,
            );
        }

        this.schema.raw(`DROP TRIGGER IF EXISTS users_remember_deleted_admin ON users`);
        this.schema.raw(`DROP FUNCTION IF EXISTS remember_deleted_admin()`);
    }
}
