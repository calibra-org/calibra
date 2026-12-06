import type { AccessToken } from "@adonisjs/auth/access_tokens";
import { withAuthFinder } from "@adonisjs/auth/mixins/lucid";
import { compose } from "@adonisjs/core/helpers";
import hash from "@adonisjs/core/services/hash";
import { beforeSave, scope } from "@adonisjs/lucid/orm";

import { AccountSchema } from "#database/schema";
import { ACCOUNT_APP_COLUMNS } from "#database/sql/account_grants";
import { RequestAccessTokensProvider } from "#services/auth/access_tokens_provider";

/**
 * Hashes the plaintext assigned to `passwordHash` on save and adds `verifyCredentials`. **An existing
 * hash never goes through the model**: assigning one and saving would hash it a second time and lock
 * the person out. The conversion moves hashes with the query builder; every other password write
 * passes plaintext through `AccountService.setPassword` (`docs/multi-workspace.md` §3.1, §3.5).
 */
const AuthFinder = withAuthFinder(() => hash.use("scrypt"), {
    uids: ["email"],
    passwordColumnName: "passwordHash",
});

/**
 * A global staff account (`docs/multi-workspace.md` §3.1): one login per person, belonging to any
 * number of shops through membership rows in `users` (`users.account_id`). Shoppers never have one.
 *
 * No `tenantId`, so `start/tenant_scope` leaves it alone, and the model is pinned to
 * `postgres_admin`: the runtime role may only select {@link ACCOUNT_APP_COLUMNS}. A read on a tenant
 * request transaction must pass that client and apply the `summary` scope, and no tenant model
 * declares a relation to this one (a preload selects `*`).
 */
export default class Account extends compose(AccountSchema, AuthFinder) {
    static table = "accounts";
    static connection = "postgres_admin";

    declare currentAccessToken?: AccessToken;

    /** The columns the runtime role may read; required for any read on a tenant request transaction. */
    static summary = scope((query) => {
        query.select([...ACCOUNT_APP_COLUMNS]);
    });

    /**
     * `act_` bearer tokens (`account_access_tokens`): one token for every shop the account belongs to.
     * Every row has the type `auth_token`; impersonation is marked by abilities.
     */
    static accessTokens = RequestAccessTokensProvider.forModel(Account, {
        expiresIn: "30 days",
        prefix: "act_",
        table: "account_access_tokens",
        type: "auth_token",
        tokenSecretLength: 40,
    });

    @beforeSave()
    static normalizeContacts(account: Account) {
        if (account.$dirty.email !== undefined && typeof account.email === "string") {
            account.email = account.email.trim().toLowerCase();
        }
    }
}
