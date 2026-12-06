import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * `tenants.created_by_account_id` (`docs/multi-workspace.md` §3.4): the account that created the shop
 * (self-serve signup or the shop switcher). It is the source of the per-account shop cap count, so
 * promotions and ownership transfers never consume quota. Console-provisioned shops stay `NULL`.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(
            `ALTER TABLE tenants ADD COLUMN created_by_account_id bigint NULL REFERENCES accounts(id) ON DELETE SET NULL`,
        );
        this.schema.raw(
            `CREATE INDEX tenants_created_by_account_idx ON tenants (created_by_account_id) WHERE created_by_account_id IS NOT NULL`,
        );
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS tenants_created_by_account_idx`);
        this.schema.raw(`ALTER TABLE tenants DROP COLUMN IF EXISTS created_by_account_id`);
    }
}
