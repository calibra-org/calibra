import { McpRequestLogSchema } from "#database/schema";

/**
 * One API request made by a grant (`docs/mcp.md` §3.4, §4.9.6). PII routes write it synchronously on
 * the request transaction; every other row is written after the response on `postgres_admin` with
 * an explicit `tenantId`.
 */
export default class McpRequestLog extends McpRequestLogSchema {
    static table = "mcp_request_log";
}
