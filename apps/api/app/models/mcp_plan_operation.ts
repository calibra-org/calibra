import { McpPlanOperationSchema } from "#database/schema";

/**
 * One operation of an MCP plan (`docs/mcp.md` §3.4, §4.6), consumed once by index inside the request
 * transaction that applies it; `reqSha256` binds it to the exact request (`#services/ai/plan_hash`).
 */
export default class McpPlanOperation extends McpPlanOperationSchema {
    static table = "mcp_plan_operations";
}
