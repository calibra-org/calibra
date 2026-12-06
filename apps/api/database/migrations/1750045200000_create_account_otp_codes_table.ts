import { BaseSchema } from "@adonisjs/lucid/schema";

import { accountGrantsDoBlock } from "#database/sql/account_grants";

/**
 * One-time codes for global staff accounts (`docs/multi-workspace.md` §3.3): tenant-less phone or email
 * login (`purpose = 'login'`, no account yet) and the proof step of a contact change
 * (`phone_change` / `email_change`, bound to the account). `otp_codes` is per-tenant with RLS, so it
 * cannot serve a login that has no shop. Only `postgres_admin` touches it.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE account_otp_codes (
                id bigserial PRIMARY KEY,
                account_id bigint NULL REFERENCES accounts(id) ON DELETE CASCADE,
                channel varchar(8) NOT NULL CONSTRAINT account_otp_codes_channel_check CHECK (channel IN ('sms', 'email')),
                destination varchar(254) NOT NULL,
                code_hash varchar(128) NOT NULL,
                purpose varchar(16) NOT NULL CONSTRAINT account_otp_codes_purpose_check CHECK (purpose IN ('login', 'phone_change', 'email_change')),
                attempts smallint NOT NULL DEFAULT 0,
                expires_at timestamptz NOT NULL,
                consumed_at timestamptz NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT account_otp_codes_account_check CHECK ((purpose = 'login') = (account_id IS NULL))
            )
        `);
        this.schema.raw(`CREATE INDEX account_otp_codes_destination_idx ON account_otp_codes (destination, created_at DESC)`);
        this.schema.raw(accountGrantsDoBlock("account_otp_codes"));
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS account_otp_codes`);
    }
}
