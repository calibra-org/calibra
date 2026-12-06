import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Account codes gain `purpose = 'reauth'` (`docs/multi-workspace.md` §4.2, P3-team review notes): a
 * code by SMS to the account's verified phone is the second proof `POST /staff/auth/reauth` accepts,
 * so an owner who signed up by phone and never chose a password can still close or hand over a shop.
 * A reauth code is bound to the account, so the existing `account_otp_codes_account_check` holds.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`ALTER TABLE account_otp_codes DROP CONSTRAINT account_otp_codes_purpose_check`);
        this.schema.raw(
            `ALTER TABLE account_otp_codes ADD CONSTRAINT account_otp_codes_purpose_check CHECK (purpose IN ('login', 'phone_change', 'email_change', 'reauth'))`,
        );
    }

    async down() {
        this.schema.raw(`DELETE FROM account_otp_codes WHERE purpose = 'reauth'`);
        this.schema.raw(`ALTER TABLE account_otp_codes DROP CONSTRAINT account_otp_codes_purpose_check`);
        this.schema.raw(
            `ALTER TABLE account_otp_codes ADD CONSTRAINT account_otp_codes_purpose_check CHECK (purpose IN ('login', 'phone_change', 'email_change'))`,
        );
    }
}
