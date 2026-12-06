import { AccountOtpCodeSchema } from "#database/schema";

/** What an account code proves: a tenant-less login, or a new email / phone (`docs/multi-workspace.md` §3.3). */
export const ACCOUNT_OTP_PURPOSES = ["login", "phone_change", "email_change"] as const;
export type AccountOtpPurpose = (typeof ACCOUNT_OTP_PURPOSES)[number];

/**
 * A one-time code for a global staff account (global, no RLS). Only `postgres_admin` may touch the
 * table; the runtime role has no grant at all.
 */
export default class AccountOtpCode extends AccountOtpCodeSchema {
    static table = "account_otp_codes";
    static connection = "postgres_admin";
}
