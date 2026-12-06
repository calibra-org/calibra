import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Account-keyed password resets (`docs/multi-workspace.md` §3.8). Staff resets mint `account_id` rows
 * (the hash lives on the account); shopper resets keep `user_id`. Exactly one of the two is set. The
 * conversion already deleted every unused staff `user_id` token, so no old reset or owner-invite link
 * survives the cutover.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(
            `ALTER TABLE password_reset_tokens ADD COLUMN account_id bigint NULL REFERENCES accounts(id) ON DELETE CASCADE`,
        );
        this.schema.raw(`ALTER TABLE password_reset_tokens ALTER COLUMN user_id DROP NOT NULL`);
        this.schema.raw(
            `ALTER TABLE password_reset_tokens ADD CONSTRAINT password_reset_tokens_subject_check CHECK (num_nonnulls(user_id, account_id) = 1)`,
        );
        this.schema.raw(
            `CREATE INDEX password_reset_tokens_account_id_idx ON password_reset_tokens (account_id) WHERE account_id IS NOT NULL`,
        );
    }

    async down() {
        this.schema.raw(`DELETE FROM password_reset_tokens WHERE account_id IS NOT NULL`);
        this.schema.raw(`DROP INDEX IF EXISTS password_reset_tokens_account_id_idx`);
        this.schema.raw(`ALTER TABLE password_reset_tokens DROP CONSTRAINT IF EXISTS password_reset_tokens_subject_check`);
        this.schema.raw(`ALTER TABLE password_reset_tokens ALTER COLUMN user_id SET NOT NULL`);
        this.schema.raw(`ALTER TABLE password_reset_tokens DROP COLUMN IF EXISTS account_id`);
    }
}
