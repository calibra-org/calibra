import { SignupVerificationSchema } from "#database/schema";

/**
 * One OTP sent to a phone on raayti.com/signup, and, once verified, its single-use `svt_`
 * verification token (global control-plane data, no RLS). Only the code's
 * `HMAC(APP_KEY, phone + ":" + code)` and the token's sha256 are stored. Read and written on the
 * `postgres_admin` connection only; pruned after 30 days by `SignupPruneJob`.
 */
export default class SignupVerification extends SignupVerificationSchema {
    static table = "signup_verifications";
    static connection = "postgres_admin";
}
