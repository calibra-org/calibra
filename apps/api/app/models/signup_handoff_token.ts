import { SignupHandoffTokenSchema } from "#database/schema";

/**
 * The one-time, 120-second code that lands a new owner logged in on their shop's admin (only its
 * sha256 is stored). Tenant-scoped with FORCE RLS like `ComposerHandoffToken`: minted on
 * `postgres_admin` inside the provisioning transaction, consumed on the tenant request transaction.
 */
export default class SignupHandoffToken extends SignupHandoffTokenSchema {
    static table = "signup_handoff_tokens";
}
