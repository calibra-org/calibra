/**
 * The runtime role's privileges on the global account tables (`docs/multi-workspace.md` §3.1) and on
 * the global MCP tables (`docs/mcp.md` §3.1: the OAuth clients, the authorization requests and the
 * security events).
 *
 * `accounts` has no RLS, so a SQL bug in any tenant request running as the app role could otherwise
 * read or rewrite every staff password hash. The app role therefore reads only the public columns of
 * `accounts`, may only bump `last_used_at` on `account_access_tokens` (the staff guard verifies the
 * bearer on the request transaction), and has no access at all to `account_otp_codes`. Every
 * credential read and every account write happens on `postgres_admin`.
 *
 * The blanket `GRANT … ON ALL TABLES` in `bootstrapRoles` would undo these revokes, so it re-applies
 * them right after; the account migrations apply them once at creation.
 */

/** The `accounts` columns the app role may select. `password_hash`, `max_shops` and timestamps are not among them. */
export const ACCOUNT_APP_COLUMNS = [
    "id",
    "email",
    "phone",
    "display_name",
    "locale",
    "avatar",
    "email_verified_at",
    "phone_verified_at",
    "deactivated_at",
] as const;

/**
 * The `oauth_clients` columns the app role may select (`docs/mcp.md` §3.4): the approve endpoint is a
 * tenant request and shows the client, but the raw metadata document, the fetch bookkeeping and the
 * registering IP stay on `postgres_admin`.
 */
export const OAUTH_CLIENT_APP_COLUMNS = [
    "id",
    "client_id",
    "kind",
    "client_name",
    "client_uri",
    "logo_uri",
    "verified",
    "redirect_uris",
    "blocked_at",
] as const;

/**
 * Every global table {@link accountGrantStatements} narrows: the account tables, plus the global MCP
 * tables (`docs/mcp.md` §3.1). `bootstrapRoles` re-applies the narrowing to the ones present.
 */
export const NARROWED_GLOBAL_TABLES = [
    "accounts",
    "account_access_tokens",
    "account_otp_codes",
    "oauth_clients",
    "oauth_authorization_requests",
    "oauth_security_events",
] as const;

export type NarrowedGlobalTable = (typeof NARROWED_GLOBAL_TABLES)[number];

/** Quote a Postgres identifier (role name). */
function ident(value: string): string {
    return `"${value.replaceAll('"', '""')}"`;
}

/**
 * The statements that narrow `role`'s privileges on each account table that exists. `tables` lists
 * the ones present (a fresh database before the account migrations has none).
 */
export function accountGrantStatements(role: string, tables: ReadonlySet<string>): string[] {
    const r = ident(role);
    const out: string[] = [];
    if (tables.has("accounts")) {
        out.push(`REVOKE ALL ON accounts FROM ${r}`);
        out.push(`GRANT SELECT (${ACCOUNT_APP_COLUMNS.join(", ")}) ON accounts TO ${r}`);
    }
    if (tables.has("account_access_tokens")) {
        out.push(`REVOKE ALL ON account_access_tokens FROM ${r}`);
        out.push(`GRANT SELECT, UPDATE (last_used_at) ON account_access_tokens TO ${r}`);
    }
    if (tables.has("account_otp_codes")) {
        out.push(`REVOKE ALL ON account_otp_codes FROM ${r}`);
    }
    if (tables.has("oauth_clients")) {
        out.push(`REVOKE ALL ON oauth_clients FROM ${r}`);
        out.push(`GRANT SELECT (${OAUTH_CLIENT_APP_COLUMNS.join(", ")}) ON oauth_clients TO ${r}`);
    }
    if (tables.has("oauth_authorization_requests")) {
        out.push(`REVOKE ALL ON oauth_authorization_requests FROM ${r}`);
        out.push(`GRANT SELECT, UPDATE (consumed_at, decision, account_id, tenant_id) ON oauth_authorization_requests TO ${r}`);
    }
    if (tables.has("oauth_security_events")) {
        out.push(`REVOKE ALL ON oauth_security_events FROM ${r}`);
    }
    return out;
}

/**
 * A `DO` block for migrations: applies {@link accountGrantStatements} to the conventional runtime
 * role `raayti_app` when it exists and is a plain role (never the superuser or the migrating role
 * itself, which is the case in the single-role CI database).
 */
export function accountGrantsDoBlock(table: NarrowedGlobalTable): string {
    const body = accountGrantStatements("raayti_app", new Set([table]))
        .map((sql) => `EXECUTE ${quoteLiteral(sql)};`)
        .join("\n                ");
    return `
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'raayti_app' AND NOT rolsuper AND rolname <> current_user) THEN
                ${body}
            END IF;
        END
        $$`;
}

function quoteLiteral(value: string): string {
    return `'${value.replaceAll("'", "''")}'`;
}
