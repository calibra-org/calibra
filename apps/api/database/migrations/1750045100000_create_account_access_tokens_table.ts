import { BaseSchema } from "@adonisjs/lucid/schema";

import { accountGrantsDoBlock } from "#database/sql/account_grants";

/**
 * Bearer tokens of global staff accounts (`act_`, `docs/multi-workspace.md` §2.3 / §3.2): the shape of
 * `platform_access_tokens`, tokenable on `accounts`. One token serves every shop the account belongs
 * to; it carries no shop and no role. Every row has the single type `auth_token` (impersonation is
 * marked by abilities). The runtime role may read rows and bump `last_used_at` only; minting and
 * deleting happen on `postgres_admin`.
 */
export default class extends BaseSchema {
    protected tableName = "account_access_tokens";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tokenable_id").unsigned().notNullable().references("id").inTable("accounts").onDelete("CASCADE");
            table.string("type", 64).notNullable();
            table.string("name", 200).nullable();
            table.string("hash", 255).notNullable();
            table.text("abilities").notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("last_used_at", { useTz: true }).nullable();
            table.timestamp("expires_at", { useTz: true }).nullable();

            table.index(["tokenable_id"], "account_access_tokens_tokenable_id_idx");
            table.index(["hash"], "account_access_tokens_hash_idx");
        });
        this.schema.raw(accountGrantsDoBlock("account_access_tokens"));
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
