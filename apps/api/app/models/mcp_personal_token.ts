import { McpPersonalTokenSchema } from "#database/schema";

/**
 * A personal access token (`raayti_mpt_…`, `docs/mcp.md` §3.4, §4.3), tied to its own `personal`
 * grant. Only the sha256 and the last four characters are stored.
 */
export default class McpPersonalToken extends McpPersonalTokenSchema {
    static table = "mcp_personal_tokens";
}
