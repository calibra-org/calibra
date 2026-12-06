import db from "@adonisjs/lucid/services/db";

/**
 * Truncate every phase-03 table between tests. RESTART IDENTITY keeps `bigserial` columns from
 * leaking row IDs across tests (so assertions on `id` stay stable when a test creates a single
 * row). CASCADE handles the FK from auth_access_tokens / customer_addresses / iran_profiles to the
 * parents in one call. Global accounts go too (a DELETE, so `tenants.created_by_account_id` is
 * nulled rather than the tenants truncated): every membership pointing at one was just truncated, and
 * an account left behind would make the next operator provisioning of its email a 409.
 */
export async function truncatePhase03Tables(): Promise<void> {
    const tables = [
        "customer_iran_profiles",
        "customer_downloads",
        "customer_addresses",
        "customers",
        "password_reset_tokens",
        "auth_access_tokens",
        "users",
        "admin_audit_log",
    ];
    await db.rawQuery(`TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);
    await db.rawQuery("DELETE FROM accounts");
}
