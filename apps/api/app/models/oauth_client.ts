import { OauthClientSchema } from "#database/schema";

/**
 * An OAuth client of the MCP authorization server (`docs/mcp.md` §3.4, §4.1.6): a CIMD document URL or
 * a DCR registration. Global, no RLS, written on `postgres_admin` only; the runtime role may select
 * only `OAUTH_CLIENT_APP_COLUMNS`, so a tenant request reads it with an explicit column list.
 */
export default class OauthClient extends OauthClientSchema {
    static table = "oauth_clients";
}
