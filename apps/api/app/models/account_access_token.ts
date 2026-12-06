import { AccountAccessTokenSchema } from "#database/schema";

/**
 * A row of `account_access_tokens` (`act_` bearer tokens of global staff accounts). Minting and
 * verifying go through `Account.accessTokens`; this model exists for bulk reads and deletes
 * (`AccountService.setPassword`, `deactivate`). Pinned to `postgres_admin`: the runtime role may
 * only read rows and bump `last_used_at`.
 */
export default class AccountAccessToken extends AccountAccessTokenSchema {
    static table = "account_access_tokens";
    static connection = "postgres_admin";
}
