import db from "@adonisjs/lucid/services/db";

import { maybeTenantContext } from "#services/tenant_context";

/**
 * Whether the staff account behind a membership may still act: it exists and has no
 * `deactivated_at`. Read on the request transaction when one is active (the runtime role may select
 * `accounts.deactivated_at`), else on the default connection. A membership without an account is
 * never active.
 */
export async function isAccountActive(accountId: bigint | number | string | null | undefined): Promise<boolean> {
    if (accountId === null || accountId === undefined) return false;
    const store = maybeTenantContext();
    const client = store ? await store.ensure() : db.connection();
    const account = (await client.from("accounts").where("id", String(accountId)).select("deactivated_at").first()) as {
        deactivated_at: Date | null;
    } | null;
    return !!account && account.deactivated_at === null;
}
