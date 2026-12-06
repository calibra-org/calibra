import { BaseSchema } from "@adonisjs/lucid/schema";

import { accountGrantsDoBlock } from "#database/sql/account_grants";

/**
 * Global staff accounts (`docs/multi-workspace.md` §3.1). One person, one login: an account belongs to
 * any number of shops through membership rows in `users` (`users.account_id`, migration
 * `1750045400000`). Shoppers never get an account.
 *
 * Global control-plane data: no `tenant_id`, no RLS. Keyed on email **or** phone because self-serve
 * owners are often phone-only. A contact is only a login handle until its `*_verified_at` is set;
 * nothing grants a shop, membership or invitation by an unverified contact. `max_shops` is the
 * operator's override of the per-account shop cap (`ACCOUNT_MAX_SHOPS`, §3.9). A live account always
 * keeps a contact; only a deactivated one may have none (a phone-only account whose unverified phone a
 * signup proved for someone else, see the plan's review notes).
 *
 * The runtime role reads only the public columns (never `password_hash`) and cannot write the table
 * (`#database/sql/account_grants`); credentials and every account write live on `postgres_admin`.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`CREATE EXTENSION IF NOT EXISTS citext`);
        this.schema.raw(`
            CREATE TABLE accounts (
                id bigserial PRIMARY KEY,
                email citext NULL,
                phone varchar(20) NULL,
                password_hash varchar(255) NOT NULL,
                display_name varchar(120) NULL,
                locale varchar(8) NOT NULL DEFAULT 'fa',
                avatar jsonb NULL,
                email_verified_at timestamptz NULL,
                phone_verified_at timestamptz NULL,
                last_login_at timestamptz NULL,
                max_shops integer NULL CONSTRAINT accounts_max_shops_check CHECK (max_shops IS NULL OR max_shops BETWEEN 0 AND 1000),
                deactivated_at timestamptz NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT accounts_contact_check CHECK (email IS NOT NULL OR phone IS NOT NULL OR deactivated_at IS NOT NULL)
            )
        `);
        this.schema.raw(`CREATE UNIQUE INDEX accounts_email_unique ON accounts (email) WHERE email IS NOT NULL`);
        this.schema.raw(`CREATE UNIQUE INDEX accounts_phone_unique ON accounts (phone) WHERE phone IS NOT NULL`);
        this.schema.raw(accountGrantsDoBlock("accounts"));
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS accounts`);
    }
}
