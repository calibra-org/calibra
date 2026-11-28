import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Distinguish owner-invite tokens from forgot-password tokens. Both share the same hashed,
 * single-use row shape and the same `POST /auth/password/reset` consumer; only the TTL (7 days for
 * an invite vs. the short reset window) and the rate-limit bucket differ, so a `purpose` column is
 * enough — no second table.
 */
export default class extends BaseSchema {
    protected tableName = "password_reset_tokens";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.string("purpose", 8).notNullable().defaultTo("reset");
        });
        this.schema.raw(
            `ALTER TABLE ${this.tableName} ADD CONSTRAINT password_reset_tokens_purpose_check CHECK (purpose IN ('reset', 'invite'))`,
        );
    }

    async down() {
        this.schema.raw(`ALTER TABLE ${this.tableName} DROP CONSTRAINT IF EXISTS password_reset_tokens_purpose_check`);
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumn("purpose");
        });
    }
}
